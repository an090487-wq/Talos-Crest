import { invoke } from "@tauri-apps/api/core";
import { askConfirm, askText } from "./ui/dialogs";
import { workspaceRoot } from "./workspace";
import { sameWorkspaceRoot } from "./workspace-paths";

interface GitFileStatus {
  path: string;
  status: string;
  staged: boolean;
  conflict: boolean;
  originalPath?: string | null;
}

interface GitRepoInfo {
  root: string;
  branch: string;
  upstream: string | null;
  remote: string | null;
  ahead: number;
  behind: number;
  detached: boolean;
}

interface GitBranch {
  name: string;
  current: boolean;
  upstream: string | null;
}

interface GitRemote {
  name: string;
  url: string;
}

interface GitCommit {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  date: string;
}

let initialized = false;
let refreshing = false;
let pendingRefresh = false;
let refreshGeneration = 0;
let committing = false;
let refreshTimer = 0;
let mutationQueue: Promise<void> = Promise.resolve();
let branchSelection: string | null = null;
let remoteSelection: string | null = null;
let diffRequest = 0;
let currentRoot: string | null = null;
let repoInfo: GitRepoInfo | null = null;
let entries: GitFileStatus[] = [];
let branches: GitBranch[] = [];
let remotes: GitRemote[] = [];
let commits: GitCommit[] = [];
let selectedFile: { path: string; staged: boolean } | null = null;
let selectedCommit: string | null = null;
let diffOpenPath: string | null = null;

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing Source Control element: ${id}`);
  return node as T;
}

function pane(): HTMLElement {
  return el("source-control-pane");
}

function setStatus(text: string): void {
  el("sc-status").textContent = text;
}

function setBusy(value: boolean): void {
  document.dispatchEvent(new CustomEvent<boolean>("talos:source-control-busy", { detail: value }));
}

function withGitAction<T>(run: () => Promise<T>): Promise<T> {
  const task = mutationQueue.then(async () => {
    setBusy(true);
    try {
      return await run();
    } finally {
      setBusy(false);
    }
  });
  mutationQueue = task.then(() => undefined, () => undefined);
  return task;
}

function friendlyGitError(error: unknown): string {
  const raw = String(error instanceof Error ? error.message : error);
  if (/terminal prompt|authentication failed|could not read username|permission denied \(publickey\)|(^|\s)(401|403)(\s|$)/i.test(raw)) {
    return `${raw} — configure a Git credential helper or SSH key first; Talos does not store passwords.`;
  }
  return raw;
}

function reportError(error: unknown): void {
  const message = friendlyGitError(error);
  setStatus(message);
  document.dispatchEvent(new CustomEvent<string>("talos:open-error", { detail: message }));
}

function setRepoControlsEnabled(enabled: boolean): void {
  for (const id of [
    "sc-stage-all", "sc-unstage-all", "sc-fetch", "sc-pull", "sc-push",
    "sc-commit", "sc-message", "sc-branch", "sc-remote",
  ]) {
    const node = document.getElementById(id) as HTMLButtonElement | HTMLSelectElement | HTMLTextAreaElement | null;
    if (node) node.disabled = !enabled;
  }
}

function absoluteRepoPath(relative: string): string {
  const base = (repoInfo?.root ?? currentRoot ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  const clean = relative.replace(/\\/g, "/").replace(/^\.\//, "");
  return base ? `${base}/${clean}` : clean;
}

function actionButton(label: string, title: string, run: () => void | Promise<void>): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mini";
  button.textContent = label;
  button.title = title;
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    void withGitAction(() => Promise.resolve().then(run)).catch(reportError);
  });
  return button;
}

function emptyRow(text: string): HTMLElement {
  const row = document.createElement("div");
  row.className = "sc-empty";
  row.textContent = text;
  return row;
}

// Git rename entries carry the original path in a separate record. Acting on
// only the new path leaves the old deletion staged (or, for discard, deletes
// the moved file without restoring the original), so both sides travel together.
function entryPaths(entry: GitFileStatus): string[] {
  return entry.originalPath && entry.originalPath !== entry.path
    ? [entry.path, entry.originalPath]
    : [entry.path];
}

function uniqueEntryPaths(items: GitFileStatus[]): string[] {
  const seen = new Set<string>();
  const paths: string[] = [];
  for (const item of items) {
    for (const path of entryPaths(item)) {
      if (!seen.has(path)) {
        seen.add(path);
        paths.push(path);
      }
    }
  }
  return paths;
}

function renderFileGroup(containerId: string, items: GitFileStatus[], staged: boolean): void {
  const container = el(containerId);
  container.replaceChildren();
  if (!items.length) {
    container.append(emptyRow(staged ? "Nothing staged yet." : "No changes."));
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const entry of items) {
    const row = document.createElement("div");
    row.className = `sc-row${entry.conflict ? " conflict" : ""}`;
    if (selectedFile?.path === entry.path && selectedFile.staged === entry.staged) {
      row.classList.add("selected");
    }

    const marker = document.createElement("span");
    marker.className = "sc-status";
    marker.textContent = entry.conflict ? "!" : staged ? "✓" : entry.status.charAt(0).toUpperCase();
    marker.title = entry.status;

    const name = document.createElement("button");
    name.type = "button";
    name.className = "sc-path";
    name.textContent = entry.originalPath
      ? `${entry.originalPath} → ${entry.path}`
      : entry.path;
    name.title = `Show diff for ${entry.path}`;
    name.addEventListener("click", () => {
      void showFileDiff(entry).catch(reportError);
    });

    const badge = document.createElement("span");
    badge.className = "sc-badge";
    badge.textContent = entry.status;

    const actions = document.createElement("div");
    actions.className = "sc-actions";
    if (entry.conflict) {
      actions.append(actionButton("+", "Mark conflict resolved and stage", () => stagePaths([entry.path])));
    } else if (staged) {
      actions.append(actionButton("−", "Unstage", () => unstagePaths(entryPaths(entry))));
    } else {
      actions.append(actionButton("+", "Stage", () => stagePaths(entryPaths(entry))));
      actions.append(actionButton("⊘", "Add to .gitignore", () => ignorePaths([entry.path])));
      actions.append(actionButton("×", "Discard local changes", () => discardPaths(entryPaths(entry))));
    }

    row.append(marker, name, badge, actions);
    fragment.append(row);
  }
  container.append(fragment);
}

function renderHistory(): void {
  const container = el("sc-history");
  container.replaceChildren();
  if (!commits.length) {
    container.append(emptyRow("No commits yet."));
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const commit of commits) {
    const row = document.createElement("div");
    row.className = "sc-row";
    if (selectedCommit === commit.hash) row.classList.add("selected");

    const marker = document.createElement("span");
    marker.className = "sc-status";
    marker.textContent = "◷";
    const name = document.createElement("button");
    name.type = "button";
    name.className = "sc-path";
    name.textContent = `${commit.shortHash}  ${commit.subject}`;
    name.title = `${commit.author} · ${commit.date}`;
    name.addEventListener("click", () => {
      void showCommitDiff(commit).catch(reportError);
    });
    const badge = document.createElement("span");
    badge.className = "sc-badge";
    badge.textContent = commit.date || commit.author;
    row.append(marker, name, badge);
    fragment.append(row);
  }
  container.append(fragment);
}

function render(): void {
  const branchSelect = el<HTMLSelectElement>("sc-branch");
  const remoteSelect = el<HTMLSelectElement>("sc-remote");
  const hasRepo = repoInfo !== null;
  const active = document.activeElement;
  const focusedId = active instanceof HTMLElement ? active.id : "";

  setRepoControlsEnabled(hasRepo);
  el<HTMLButtonElement>("sc-init").classList.toggle("hidden", hasRepo || !currentRoot);
  el("sc-repo").textContent = hasRepo
    ? `${repoInfo!.root} · ${repoInfo!.branch}${repoInfo!.upstream ? ` → ${repoInfo!.upstream}` : ""}${repoInfo!.detached ? " (detached)" : ""}`
    : currentRoot
      ? `${currentRoot} is not a Git repository`
      : "Open a folder to use Source Control";
  el("sc-sync").textContent = `↑${repoInfo?.ahead ?? 0} ↓${repoInfo?.behind ?? 0}`;

  const branchValue = branchSelection ?? (hasRepo ? repoInfo!.branch : "");
  branchSelect.replaceChildren();
  for (const branch of branches) {
    const option = document.createElement("option");
    option.value = branch.name;
    option.textContent = branch.current ? `${branch.name} ●` : branch.name;
    branchSelect.append(option);
  }
  if (hasRepo && !branches.some((branch) => branch.current)) {
    const option = document.createElement("option");
    option.value = repoInfo!.branch;
    option.textContent = `${repoInfo!.branch}${repoInfo!.detached ? " (detached)" : ""}`;
    branchSelect.append(option);
  }
  if (hasRepo && Array.from(branchSelect.options).some((option) => option.value === branchValue)) {
    branchSelect.value = branchValue;
  } else if (hasRepo) {
    branchSelect.value = repoInfo!.branch;
  }
  branchSelection = branchSelect.value || null;
  branchSelect.disabled = !hasRepo || branchSelect.options.length === 0;

  const remoteValue = remoteSelection ?? remoteSelect.value ?? "";
  remoteSelect.replaceChildren();
  for (const remote of remotes) {
    const option = document.createElement("option");
    option.value = remote.name;
    option.textContent = remote.name;
    option.title = remote.url;
    remoteSelect.append(option);
  }
  if (!remotes.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "No remote";
    remoteSelect.append(option);
  } else if (remotes.some((remote) => remote.name === remoteValue)) {
    remoteSelect.value = remoteValue;
  } else {
    remoteSelect.value = remotes[0].name;
  }
  remoteSelection = remoteSelect.value || null;
  for (const id of ["sc-fetch", "sc-pull", "sc-push"]) {
    el<HTMLButtonElement>(id).disabled = !hasRepo || remotes.length === 0;
  }

  renderFileGroup("sc-conflicts", entries.filter((entry) => entry.conflict), false);
  renderFileGroup("sc-staged", entries.filter((entry) => entry.staged && !entry.conflict), true);
  renderFileGroup("sc-changes", entries.filter((entry) => !entry.staged && !entry.conflict), false);
  renderHistory();

  if (focusedId === "sc-branch" || focusedId === "sc-remote") el(focusedId).focus();
}

async function refresh(): Promise<void> {
  const root = workspaceRoot();
  if (!root) {
    refreshGeneration += 1;
    closeDiff(false);
    currentRoot = null;
    repoInfo = null;
    entries = [];
    branches = [];
    remotes = [];
    commits = [];
    render();
    setStatus("Open a folder to use Source Control.");
    return;
  }

  if (refreshing) {
    // Invalidate the in-flight read and queue a fresh one instead of letting
    // stale Git data land on top of the newly selected workspace.
    refreshGeneration += 1;
    pendingRefresh = true;
    return;
  }
  // A diff from the previous workspace (or the previous repository root) must
  // not stay visible over a different set of changes.
  const rootChanged = currentRoot !== null && !sameWorkspaceRoot(currentRoot, root);
  if (rootChanged) closeDiff(false);
  const generation = ++refreshGeneration;
  const previousRepoRoot = repoInfo?.root ?? null;
  currentRoot = root;
  refreshing = true;
  try {
    setStatus("Reading Git status…");
    const repo = await invoke<GitRepoInfo | null>("git_repo_info", { root });
    if (generation !== refreshGeneration) return;
    repoInfo = repo;
    if (!repo) {
      closeDiff(false);
      entries = [];
      branches = [];
      remotes = [];
      commits = [];
      render();
      setStatus("No Git repository found. Choose Initialize to create one.");
      return;
    }
    if (previousRepoRoot && !sameWorkspaceRoot(previousRepoRoot, repo.root)) closeDiff(false);
    const [status, branchList, remoteList, log] = await Promise.all([
      invoke<GitFileStatus[]>("git_status", { root }),
      invoke<GitBranch[]>("git_branches", { root }),
      invoke<GitRemote[]>("git_remotes", { root }),
      invoke<GitCommit[]>("git_log", { root, limit: 12 }),
    ]);
    if (generation !== refreshGeneration) return;
    entries = status;
    branches = branchList;
    remotes = remoteList;
    commits = log;
    render();
    const conflicts = entries.filter((entry) => entry.conflict).length;
    setStatus(conflicts
      ? `${conflicts} merge conflict${conflicts === 1 ? "" : "s"} need attention.`
      : `${entries.length} change${entries.length === 1 ? "" : "s"}.`);
  } finally {
    refreshing = false;
    if (pendingRefresh) {
      pendingRefresh = false;
      void refresh().catch(reportError);
    }
  }
}

function scheduleRefresh(): void {
  if (pane().classList.contains("hidden")) return;
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => {
    void refresh().catch(reportError);
  }, 250);
}

async function requireRoot(): Promise<string> {
  // Actions must target the repository that produced the visible rows, even
  // if the workspace root changed while a refresh was still in flight.
  const root = repoInfo?.root ?? currentRoot;
  if (!root) throw new Error("Open a folder before using Source Control.");
  return root;
}

// Git command lines are limited (32 KiB on Windows) and the backend caps one
// request at 500 paths. Stage All on a large first import must still work, so
// split path actions into batches and refresh once at the end.
const GIT_PATH_BATCH = 200;

async function invokeInPathBatches<T>(
  paths: string[],
  run: (batch: string[]) => Promise<T>,
): Promise<T[]> {
  const results: T[] = [];
  for (let index = 0; index < paths.length; index += GIT_PATH_BATCH) {
    results.push(await run(paths.slice(index, index + GIT_PATH_BATCH)));
  }
  return results;
}

async function stagePaths(paths: string[]): Promise<void> {
  const root = await requireRoot();
  await invokeInPathBatches(paths, (batch) => invoke("git_stage", { root, paths: batch }));
  dropDiffForPaths(paths);
  await refresh();
}

async function unstagePaths(paths: string[]): Promise<void> {
  const root = await requireRoot();
  await invokeInPathBatches(paths, (batch) => invoke("git_unstage", { root, paths: batch }));
  dropDiffForPaths(paths);
  await refresh();
}

async function discardPaths(paths: string[]): Promise<void> {
  const root = await requireRoot();
  const label = paths.length === 1 ? paths[0] : `${paths.length} files`;
  if (!(await askConfirm("Discard unstaged changes?", `Discard unstaged changes in ${label}? Staged changes are kept. This cannot be undone.`, {
    confirmLabel: "Discard",
    cancelLabel: "Keep",
    tone: "danger",
  }))) return;
  await invokeInPathBatches(paths, (batch) => invoke("git_discard", { root, paths: batch }));
  dropDiffForPaths(paths);
  await refresh();
}

async function ignorePaths(paths: string[]): Promise<void> {
  const root = await requireRoot();
  const counts = await invokeInPathBatches(paths, (batch) => invoke<number>("git_ignore", { root, paths: batch }));
  const added = counts.reduce((total, count) => total + count, 0);
  dropDiffForPaths(paths);
  await refresh();
  setStatus(added ? `Added ${added} rule${added === 1 ? "" : "s"} to .gitignore.` : "Those paths are already ignored.");
}

function closeDiff(rerender = true): void {
  diffRequest += 1;
  el("sc-diff").classList.add("hidden");
  el("sc-diff-text").textContent = "";
  el("sc-diff-name").textContent = "";
  el<HTMLButtonElement>("sc-diff-open").classList.add("hidden");
  diffOpenPath = null;
  selectedFile = null;
  selectedCommit = null;
  if (rerender && initialized) render();
}

// A mutation changes the side a diff was showing, so the old patch is stale.
function dropDiffForPaths(paths: string[]): void {
  if (selectedFile && paths.includes(selectedFile.path)) closeDiff(false);
}

function showDiff(title: string, text: string, openPath: string | null): void {
  el("sc-diff-name").textContent = title;
  el("sc-diff-text").textContent = text.trim() || "No textual changes.";
  el<HTMLButtonElement>("sc-diff-open").classList.toggle("hidden", !openPath);
  diffOpenPath = openPath;
  el("sc-diff").classList.remove("hidden");
}

async function showFileDiff(entry: GitFileStatus): Promise<void> {
  const root = await requireRoot();
  const request = ++diffRequest;
  selectedFile = { path: entry.path, staged: entry.staged };
  selectedCommit = null;
  let patch = await invoke<string>("git_diff", { root, path: entry.path, staged: entry.staged });
  if (!patch.trim() && !entry.staged && entry.status !== "deleted") {
    patch = await invoke<string>("git_file_preview", { root, path: entry.path });
  }
  if (request !== diffRequest) return;
  // A deleted file has no working copy to open; keep the diff but hide Open.
  const openPath = entry.status === "deleted" ? null : absoluteRepoPath(entry.path);
  showDiff(entry.path, patch, openPath);
  render();
}

async function showCommitDiff(commit: GitCommit): Promise<void> {
  const root = await requireRoot();
  const request = ++diffRequest;
  selectedFile = null;
  selectedCommit = commit.hash;
  const patch = await invoke<string>("git_commit_diff", { root, hash: commit.hash });
  if (request !== diffRequest) return;
  showDiff(`${commit.shortHash} ${commit.subject}`, patch, null);
  render();
}

function syncOptions(): { remote?: string; branch?: string } {
  const remote = el<HTMLSelectElement>("sc-remote").value;
  return {
    ...(remote ? { remote } : {}),
    ...(repoInfo && !repoInfo.detached ? { branch: repoInfo.branch } : {}),
  };
}

export async function openSourceControl(): Promise<void> {
  const target = pane();
  closeDiff(false);
  target.classList.remove("hidden");
  document.dispatchEvent(new CustomEvent<string>("talos:side-pane-change", { detail: target.id }));
  await refresh();
}

export function initSourceControl(): void {
  if (initialized) return;
  initialized = true;

  el("sc-refresh").addEventListener("click", () => {
    void refresh().catch(reportError);
  });
  el("sc-close").addEventListener("click", () => {
    closeDiff(false);
    pane().classList.add("hidden");
    document.dispatchEvent(new CustomEvent<string | null>("talos:side-pane-change", { detail: null }));
    document.dispatchEvent(new Event("talos:source-control-closed"));
  });
  el("sc-diff-close").addEventListener("click", () => closeDiff());
  el("sc-diff-open").addEventListener("click", () => {
    if (diffOpenPath) {
      document.dispatchEvent(new CustomEvent<string>("talos:open-path", { detail: diffOpenPath }));
    }
  });
  el("sc-branch").addEventListener("change", (event) => {
    const branch = (event.target as HTMLSelectElement).value;
    if (!branch || branch === repoInfo?.branch) return;
    branchSelection = branch;
    void withGitAction(async () => {
      const root = await requireRoot();
      await invoke("git_checkout", { root, branch });
      await refresh();
    }).catch((error) => {
      // A failed checkout must snap the dropdown back to the real branch.
      branchSelection = repoInfo?.branch ?? null;
      render();
      reportError(error);
    });
  });
  el("sc-remote").addEventListener("change", (event) => {
    remoteSelection = (event.target as HTMLSelectElement).value || null;
  });
  el("sc-init").addEventListener("click", () => {
    void withGitAction(async () => {
      const root = await requireRoot();
      await invoke("git_init", { root });
      await refresh();
    }).catch(reportError);
  });
  el("sc-stash").addEventListener("click", () => {
    void (async () => {
      const message = await askText("Stash changes", {
        label: "Stash message",
        confirmLabel: "Stash",
        value: "work in progress",
      });
      if (!message) return;
      await withGitAction(async () => {
        const root = await requireRoot();
        await invoke("git_stash_push", { root, message });
        await refresh();
      }).catch(reportError);
    })();
  });
  el("sc-stash-pop").addEventListener("click", () => {
    void withGitAction(async () => {
      const root = await requireRoot();
      await invoke("git_stash_pop", { root });
      await refresh();
    }).catch(reportError);
  });
  el("sc-blame").addEventListener("click", () => {
    void (async () => {
      const target = diffOpenPath ?? selectedFile?.path ?? null;
      if (!target) {
        reportError(new Error("Select a file first, then blame it."));
        return;
      }
      await withGitAction(async () => {
        const root = await requireRoot();
        const relative = target;
        const lines = await invoke<Array<{ line: number; author: string; commit: string; summary: string }>>(
          "git_blame",
          { root, path: relative },
        );
        const text = lines.length
          ? lines.map((l) => `${String(l.line).padStart(5)}  ${l.commit.slice(0, 7)}  ${l.author || "?"}  ${l.summary}`).join("\n")
          : "No blame information (file may be untracked or new).";
        showDiff(`Blame — ${relative}`, text, target);
      }).catch(reportError);
    })();
  });
  el("sc-stage-all").addEventListener("click", () => {
    void withGitAction(async () => {
      await stagePaths(uniqueEntryPaths(entries.filter((entry) => !entry.staged && !entry.conflict)));
    }).catch(reportError);
  });
  el("sc-unstage-all").addEventListener("click", () => {
    void withGitAction(async () => {
      await unstagePaths(uniqueEntryPaths(entries.filter((entry) => entry.staged)));
    }).catch(reportError);
  });
  el("sc-commit").addEventListener("click", () => {
    if (committing) return;
    void (async () => {
      const input = el<HTMLTextAreaElement>("sc-message");
      const message = input.value.trim();
      if (!message) {
        setStatus("Enter a commit message first.");
        return;
      }
      const button = el<HTMLButtonElement>("sc-commit");
      const originalLabel = button.textContent || "Commit";
      committing = true;
      button.disabled = true;
      button.textContent = "Committing…";
      try {
        await withGitAction(async () => {
          const root = await requireRoot();
          const output = await invoke<string>("git_commit", { root, message });
          input.value = "";
          closeDiff(false);
          await refresh();
          setStatus(output.trim().split("\n")[0] || "Commit created.");
        });
      } finally {
        committing = false;
        button.disabled = false;
        button.textContent = originalLabel;
      }
    })().catch(reportError);
  });
  el<HTMLTextAreaElement>("sc-message").addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      el<HTMLButtonElement>("sc-commit").click();
    }
  });
  el("sc-fetch").addEventListener("click", () => {
    void withGitAction(async () => {
      const root = await requireRoot();
      const remote = el<HTMLSelectElement>("sc-remote").value;
      const output = await invoke<string>("git_fetch", { root, remote: remote || null });
      await refresh();
      setStatus(output.trim() || "Fetch complete.");
    }).catch(reportError);
  });
  el("sc-pull").addEventListener("click", () => {
    void withGitAction(async () => {
      const root = await requireRoot();
      const output = await invoke<string>("git_pull", { root, ...syncOptions() });
      await refresh();
      setStatus(output.trim() || "Pull complete.");
    }).catch(reportError);
  });
  el("sc-push").addEventListener("click", () => {
    void withGitAction(async () => {
      const root = await requireRoot();
      const output = await invoke<string>("git_push", { root, ...syncOptions() });
      await refresh();
      setStatus(output.trim() || "Push complete.");
    }).catch(reportError);
  });

  document.addEventListener("talos:workspace-change", scheduleRefresh);
  document.addEventListener("talos:workspace-opened", scheduleRefresh);
  document.addEventListener("talos:workspace-files-changed", (event) => {
    const detail = (event as CustomEvent<{ root?: string }>).detail;
    const root = workspaceRoot();
    // The event carries the workspace root, which may be a subdirectory of the
    // repository. Comparing it to the repository root skipped refreshes for
    // every nested workspace.
    if (detail?.root && root && !sameWorkspaceRoot(detail.root, root)) return;
    scheduleRefresh();
  });
}
