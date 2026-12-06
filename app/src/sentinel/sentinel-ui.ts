import { getWindowValue } from "../window-state";
import { runSentinelScan } from "./engine";
import { loadHistory, setSuppression } from "./store";
import { ADAPTERS, detectAdapter, parseAdapterFindings, runAdapter } from "./adapters";
import { computeScore } from "./score";
import type { SentinelFinding, SentinelReport } from "./types";

const $ = (id: string) => document.getElementById(id)!;
let lastActive = { path: null as string | null, text: null as string | null };
let lastReport: SentinelReport | null = null;
let adapterStatusLine = "Adapters: not checked yet.";

function severityLabel(f: SentinelFinding): string {
  return `${f.severity.toUpperCase()} · ${f.confidence} · ${f.category} · ${f.status}`;
}

function mergeReport(base: SentinelReport, extra: SentinelFinding[]): SentinelReport {
  const findings = [...base.findings, ...extra];
  const deduped = [...new Map(findings.map((f) => [f.id, f])).values()];
  const coverage = { ...base.coverage, limitations: [...base.coverage.limitations, "External adapter findings were merged. Advisory tools may use their own local/network advisory sources; no source code was uploaded by Talos."] };
  return { ...base, coverage, findings: deduped, score: computeScore(deduped, coverage) };
}

function render(report: SentinelReport): void {
  lastReport = report;
  $("sentinel-summary").textContent =
    `Score ${report.score.score}/100 (${report.score.label}). ${report.score.explanation}`;
  const c = report.coverage;
  const cats = Object.entries(c.categories).map(([k, v]) => `${k}: ${v}`).join("; ");
  const history = loadHistory();
  const prev = history[1];
  const delta = prev ? ` Previous scan: ${prev.score}/100 (${prev.at}).` : "";
  $("sentinel-coverage").textContent =
    `Coverage: ${c.filesAnalyzed}/${c.filesDiscovered} analyzed, ${c.filesSkipped} skipped, ${c.filesFailed} failed. ` +
    `Scanners: ${c.scanners.map((s) => `${s.name} [${s.status}${s.version !== "n/a" ? ` ${s.version}` : ""}]`).join(", ")}. ` +
    `${adapterStatusLine} Categories: ${cats}. Limitations: ${c.limitations.join(" ")}${delta}`;
  const list = $("sentinel-findings");
  list.replaceChildren();
  if (report.findings.length === 0) {
    const empty = document.createElement("div");
    empty.className = "workspace-dialog-status";
    empty.textContent = "No findings from local rules in the analyzed scope. This is not proof the project is secure.";
    list.appendChild(empty);
    return;
  }
  for (const f of report.findings) {
    const row = document.createElement("div");
    row.className = "workspace-result";
    row.setAttribute("role", "option");
    row.tabIndex = 0;
    const loc = f.file ? `${f.file}${f.line ? `:${f.line}` : ""}` : "workspace";
    const top = document.createElement("div");
    top.textContent = `[${severityLabel(f)}] ${f.title} — ${loc}`;
    const body = document.createElement("div");
    body.textContent = `${f.message} Impact: ${f.impact} Fix: ${f.remediation}`;
    body.style.fontSize = "11px";
    body.style.opacity = "0.9";
    const actions = document.createElement("div");
    actions.style.display = "flex";
    actions.style.gap = "6px";
    actions.style.marginTop = "6px";
    const reviewBtn = document.createElement("button");
    reviewBtn.className = "mini";
    reviewBtn.textContent = f.status === "reviewed" ? "Unmark reviewed" : "Mark reviewed";
    reviewBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setSuppression(f, f.status === "reviewed" ? "open" : "reviewed");
      void runAndRender(lastActive.path, lastActive.text);
    });
    const suppressBtn = document.createElement("button");
    suppressBtn.className = "mini";
    suppressBtn.textContent = f.status === "suppressed" ? "Unsuppress" : "Suppress";
    suppressBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setSuppression(f, f.status === "suppressed" ? "open" : "suppressed", "user-suppressed");
      void runAndRender(lastActive.path, lastActive.text);
    });
    actions.append(reviewBtn, suppressBtn);
    row.append(top, body, actions);
    list.appendChild(row);
  }
}

export async function openSentinel(activeFile: string | null, activeText: string | null): Promise<void> {
  lastActive = { path: activeFile, text: activeText };
  const dialog = $("sentinel-dialog") as HTMLDialogElement;
  if (!dialog.open) dialog.showModal();
  await runAndRender(activeFile, activeText);
}

export async function runAndRender(activeFile: string | null, activeText: string | null): Promise<void> {
  lastActive = { path: activeFile, text: activeText };
  $("sentinel-summary").textContent = "Scanning (local rules, on-demand)…";
  $("sentinel-coverage").textContent = "";
  $("sentinel-findings").replaceChildren();
  try {
    const report = await runSentinelScan({
      workspaceRoot: getWindowValue("talos.workspace-root"),
      activeFile,
      activeText,
    });
    render(report);
  } catch (error) {
    $("sentinel-summary").textContent = `Scan failed: ${String(error)}`;
  }
}

async function refreshAdapterStatus(): Promise<void> {
  const results = await Promise.all(ADAPTERS.map(async (a) => {
    try { return { a, r: await detectAdapter(a.id) }; }
    catch (error) { return { a, r: { tool: a.id, available: false, version: null, exit_code: null, stdout: "", stderr: "", timed_out: false, note: String(error) } }; }
  }));
  adapterStatusLine = "Adapters: " + results.map(({ a, r }) => `${a.name}=${r.available ? `available${r.version ? ` (${r.version})` : ""}` : `missing${r.note ? ` (${r.note})` : ""}`}`).join("; ") + ".";
  if (lastReport) render(lastReport);
}

const ADAPTER_NOTES: Record<string, string> = {
  npm_audit: "contacts npm registry for advisories",
  cargo_audit: "reads local Cargo.lock and advisory data (if configured by cargo-audit)",
  gitleaks: "scans local files (no source upload)",
  osv_scanner: "may query OSV advisory database depending on mode",
};

async function runExternalAdapter(id: "npm_audit" | "cargo_audit" | "gitleaks" | "osv_scanner"): Promise<void> {
  const root = getWindowValue("talos.workspace-root");
  if (!root) { $("sentinel-summary").textContent = "Select a workspace before running external scanners."; return; }
  const note = ADAPTER_NOTES[id] || "runs locally";
  $("sentinel-summary").textContent = `Running ${id} (${note})…`;
  try {
    const result = await runAdapter(id, root);
    if (!result.available) {
      adapterStatusLine = `Adapters: ${id} unavailable${result.note ? ` (${result.note})` : ""}${result.stderr ? ` — ${result.stderr.slice(0, 120)}` : ""}.`;
      $("sentinel-summary").textContent = `${id} unavailable: ${result.note || result.stderr || "not installed"}.`;
      if (lastReport) render(lastReport);
      return;
    }
    const findings = parseAdapterFindings(id, result.stdout);
    const base = lastReport ?? await runSentinelScan({ workspaceRoot: root, activeFile: lastActive.path, activeText: lastActive.text });
    const merged = mergeReport(base, findings);
    render(merged);
    $("sentinel-summary").textContent =
      `${id} completed (exit ${result.exit_code ?? "?"}, timed out: ${result.timed_out}). Parsed ${findings.length} finding(s). ` +
      `Output parsed locally; no source code uploaded. ${merged.score.explanation}`;
  } catch (error) {
    $("sentinel-summary").textContent = `${id} failed: ${String(error)}`;
  }
}

let wired = false;
let getActiveState: (() => { path: string | null; text: string | null }) | null = null;

export function initSentinel(getActive: () => { path: string | null; text: string | null }): void {
  getActiveState = getActive;
  if (wired) return;
  wired = true;
  $("sentinel-close").addEventListener("click", () => ($("sentinel-dialog") as HTMLDialogElement).close());
  $("sentinel-run").addEventListener("click", () => {
    const active = getActiveState?.() ?? { path: null, text: null };
    void runAndRender(active.path, active.text);
  });
  const bind = (id: string, tool: "npm_audit" | "cargo_audit" | "gitleaks" | "osv_scanner") => {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener("click", () => { void runExternalAdapter(tool); });
  };
  bind("sentinel-run-npm-audit", "npm_audit");
  bind("sentinel-run-cargo-audit", "cargo_audit");
  bind("sentinel-run-gitleaks", "gitleaks");
  bind("sentinel-run-osv-scanner", "osv_scanner");
  void refreshAdapterStatus();
}
