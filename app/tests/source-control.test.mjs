import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(appDir, "index.html"), "utf8");
const main = readFileSync(resolve(appDir, "src/main.ts"), "utf8");
const sourceControl = readFileSync(resolve(appDir, "src/source-control.ts"), "utf8");
const rust = readFileSync(resolve(appDir, "src-tauri/src/lib.rs"), "utf8");

test("the existing Source Control button opens a real side pane", () => {
  assert.match(html, /data-view="source-control"/);
  assert.match(html, /<aside id="source-control-pane" class="side-pane hidden"/);
  assert.match(main, /import \{ initSourceControl, openSourceControl \} from "\.\/source-control"/);
  assert.match(main, /case "source-control": \{[\s\S]*?void guard\(openSourceControl\)/);
  assert.match(main, /initSourceControl\(\);/);
  assert.match(main, /view\.source-control/);
});

test("the pane exposes the full local Git workflow", () => {
  for (const id of [
    "sc-branch", "sc-sync", "sc-refresh", "sc-stage-all", "sc-unstage-all",
    "sc-message", "sc-commit", "sc-conflicts", "sc-staged", "sc-changes",
    "sc-history", "sc-diff-text", "sc-init",
  ]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /id="sc-fetch"/);
  assert.match(html, /id="sc-pull"/);
  assert.match(html, /id="sc-push"/);
  assert.match(sourceControl, /git_stage/);
  assert.match(sourceControl, /git_unstage/);
  assert.match(sourceControl, /git_commit/);
  assert.match(sourceControl, /git_diff/);
  assert.match(sourceControl, /git_file_preview/);
});

test("commit clears stale diff UI and cannot double-submit", () => {
  assert.match(sourceControl, /function closeDiff\(rerender = true\): void/);
  assert.match(sourceControl, /if \(committing\) return;/);
  assert.match(sourceControl, /button\.textContent = "Committing…"/);
  assert.match(sourceControl, /input\.value = "";\s*closeDiff\(false\);\s*await refresh\(\);/);
  assert.match(sourceControl, /event\.stopPropagation\(\);/);
  assert.match(sourceControl, /closeDiff\(false\);\s*pane\(\)\.classList\.add\("hidden"\)/);
  assert.match(sourceControl, /CustomEvent<boolean>\("talos:source-control-busy"/);
  assert.match(sourceControl, /setBusy\(true\);[\s\S]{0,600}setBusy\(false\);/);
});

test("diff and commit areas cannot grow without bound", () => {
  assert.match(html, /#sc-message \{[^}]*max-height: 140px;/);
  assert.match(html, /#sc-diff \{[^}]*height: min\(38%, 300px\);[^}]*max-height: 300px;/);
});

test("stale refreshes and overlapping Git actions cannot overwrite current state", () => {
  assert.match(sourceControl, /let refreshGeneration = 0;/);
  assert.match(sourceControl, /let pendingRefresh = false;/);
  assert.match(sourceControl, /if \(refreshing\) \{\s*\/\/[\s\S]{0,240}refreshGeneration \+= 1;\s*pendingRefresh = true;/);
  assert.match(sourceControl, /if \(generation !== refreshGeneration\) return;/);
  assert.match(sourceControl, /function withGitAction<T>\(run: \(\) => Promise<T>\): Promise<T>/);
  assert.match(sourceControl, /mutationQueue = task\.then\(\(\) => undefined, \(\) => undefined\);/);
  assert.match(sourceControl, /const root = repoInfo\?\.root \?\? currentRoot;/);
});

test("dropdown choices and diff requests survive refreshes", () => {
  assert.match(sourceControl, /let branchSelection: string \| null = null;/);
  assert.match(sourceControl, /let remoteSelection: string \| null = null;/);
  assert.match(sourceControl, /let diffRequest = 0;/);
  assert.match(sourceControl, /if \(focusedId === "sc-branch" \|\| focusedId === "sc-remote"\) el\(focusedId\)\.focus\(\);/);
  assert.match(sourceControl, /if \(request !== diffRequest\) return;/);
  assert.match(sourceControl, /function closeDiff\(rerender = true\): void/);
});

test("remote sync is explicit and never automatic", () => {
  assert.match(sourceControl, /el\("sc-fetch"\)\.addEventListener\("click"/);
  assert.match(sourceControl, /el\("sc-pull"\)\.addEventListener\("click"/);
  assert.match(sourceControl, /el\("sc-push"\)\.addEventListener\("click"/);
  assert.doesNotMatch(sourceControl, /setInterval\(/);
  assert.match(rust, /GIT_TERMINAL_PROMPT/, "Git prompts are disabled so sync cannot hang");
  assert.match(sourceControl, /configure a Git credential helper or SSH key/);
});

test("Rust exposes branch, history, and remote commands beyond staging", () => {
  for (const command of [
    "git_repo_info", "git_branches", "git_checkout", "git_remotes",
    "git_fetch", "git_pull", "git_push", "git_log", "git_commit_diff",
    "git_discard", "git_ignore", "git_init", "git_file_preview",
  ]) {
    assert.match(rust, new RegExp(`async fn ${command}\\(`));
    assert.match(rust, new RegExp(`^\\s+${command},$`, "m"));
  }
});

test("porcelain parsing keeps both index and worktree states", () => {
  assert.match(rust, /fn parse_git_status\(bytes: &\[u8\]\)/);
  assert.match(rust, /--porcelain=v1/);
  assert.match(rust, /\.arg\("-z"\)/);
  assert.match(rust, /git_porcelain_status_keeps_staged_and_unstaged_sides/);
  assert.match(rust, /git_log_parser_reads_commit_fields/);
});

test("paths are confined to the repository and refs are validated", () => {
  assert.match(rust, /fn relative_git_path\(path: &str\)/);
  assert.match(rust, /fn contained_git_file_in\(base_dir: &Path, path: &str\)/);
  assert.match(rust, /fn git_toplevel\(root: &str\)/);
  assert.match(rust, /Path escapes the repository folder/);
  assert.match(rust, /git_paths_and_refs_reject_escapes/);
});

test("exact paths, bounded diffs, and empty repositories are handled", () => {
  assert.match(rust, /--literal-pathspecs/);
  assert.match(rust, /relative_git_path\(path\)\?;/);
  assert.match(rust, /fn truncate_git_diff/);
  assert.match(rust, /MAX_GIT_DIFF_BYTES/);
  assert.match(rust, /take\(MAX_GIT_PREVIEW_BYTES as u64 \+ 1\)/);
  assert.match(rust, /arg\("--verify"\)[\s\S]{0,60}arg\("--quiet"\)[\s\S]{0,60}arg\("HEAD"\)/);
  assert.match(rust, /if !has_head \{\s*return Ok\(Vec::new\(\)\);/);
});

test("first push sets upstream and failed branches snap back", () => {
  assert.match(rust, /fn git_has_upstream\(root: &str\)/);
  assert.match(rust, /if !git_has_upstream\(&root\)\? \{\s*cmd\.arg\("--set-upstream"\);/);
  assert.match(sourceControl, /branchSelection = repoInfo\?\.branch \?\? null;\s*render\(\);\s*reportError\(error\);/);
});

test("rename entries apply actions to both the new and original paths", () => {
  assert.match(sourceControl, /function entryPaths\(entry: GitFileStatus\): string\[\]/);
  assert.match(sourceControl, /entry\.originalPath && entry\.originalPath !== entry\.path/);
  assert.match(sourceControl, /function uniqueEntryPaths\(items: GitFileStatus\[\]\): string\[\]/);
  assert.match(sourceControl, /unstagePaths\(entryPaths\(entry\)\)/);
  assert.match(sourceControl, /stagePaths\(entryPaths\(entry\)\)/);
  assert.match(sourceControl, /discardPaths\(entryPaths\(entry\)\)/);
  assert.match(sourceControl, /stagePaths\(uniqueEntryPaths\(/);
  assert.match(sourceControl, /unstagePaths\(uniqueEntryPaths\(/);
  assert.match(rust, /for path in &paths \{\s*let mut restore = git_command\(&root\)\?;/);
});

test("discard only touches the worktree and keeps staged content", () => {
  assert.match(rust, /Discard only the working-tree side/);
  assert.match(rust, /arg\("restore"\)\.arg\("--worktree"\)\.arg\("--"\)\.arg\(path\)/);
  assert.match(rust, /arg\("ls-files"\)\.arg\("--error-unmatch"\)/);
  assert.match(sourceControl, /Discard unstaged changes in \$\{label\}\? Staged changes are kept/);
  assert.match(rust, /Commit message is too long or contains invalid characters/);
});

test("large path sets are batched below the backend limit", () => {
  assert.match(sourceControl, /const GIT_PATH_BATCH = 200;/);
  assert.match(sourceControl, /function invokeInPathBatches<T>/);
  assert.match(sourceControl, /index \+= GIT_PATH_BATCH/);
  assert.match(sourceControl, /invokeInPathBatches\(paths, \(batch\) => invoke\("git_stage"/);
  assert.match(sourceControl, /invokeInPathBatches\(paths, \(batch\) => invoke\("git_unstage"/);
  assert.match(sourceControl, /invokeInPathBatches\(paths, \(batch\) => invoke\("git_discard"/);
  assert.match(sourceControl, /counts\.reduce\(\(total, count\) => total \+ count, 0\)/);
});

test("nested workspaces refresh and stale diffs close", () => {
  assert.match(sourceControl, /const rootChanged = currentRoot !== null && !sameWorkspaceRoot\(currentRoot, root\);/);
  assert.match(sourceControl, /if \(rootChanged\) closeDiff\(false\);/);
  assert.match(sourceControl, /const root = workspaceRoot\(\);\s*\/\/[\s\S]{0,240}sameWorkspaceRoot\(detail\.root, root\)/);
  assert.match(sourceControl, /function dropDiffForPaths\(paths: string\[\]\): void \{\s*if \(selectedFile && paths\.includes\(selectedFile\.path\)\) closeDiff\(false\);/);
  assert.match(sourceControl, /dropDiffForPaths\(paths\);\s*await refresh\(\);/);
  assert.match(sourceControl, /entry\.status === "deleted" \? null : absoluteRepoPath\(entry\.path\)/);
});
