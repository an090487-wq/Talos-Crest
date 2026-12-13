import { getWindowValue } from "../window-state";
import { runSentinelScan } from "./engine";
import { loadHistory, setSuppression } from "./store";
import { ADAPTERS, detectAdapter, parseAdapterFindings, runAdapter } from "./adapters";
import { computeScore } from "./score";
import { reportToHtml, reportToJson, reportToPdfBytes } from "./report";
import { writeBytes } from "../platform";
import type { SentinelFinding, SentinelReport } from "./types";
import { save } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";

const $ = (id: string) => document.getElementById(id)!;
let lastActive = { path: null as string | null, text: null as string | null };
let lastReport: SentinelReport | null = null;
let adapterStatusLine = "Adapters: not checked yet.";
let onOpenFinding: ((file: string, line: number | null, column: number | null) => void) | null = null;

function severityLabel(f: SentinelFinding): string {
  return `${f.severity.toUpperCase()} · ${f.confidence} · ${f.category} · ${f.status}`;
}

function mergeReport(base: SentinelReport, extra: SentinelFinding[]): SentinelReport {
  const findings = [...base.findings, ...extra];
  const deduped = [...new Map(findings.map((f) => [f.id, f])).values()];
  const coverage = { ...base.coverage, limitations: [...base.coverage.limitations, "External adapter findings were merged. Advisory tools may use their own local/network advisory sources; no source code was uploaded by Talos."] };
  return { ...base, coverage, findings: deduped, score: computeScore(deduped, coverage) };
}

function filteredFindings(report: SentinelReport): SentinelFinding[] {
  const sev = (document.getElementById("sentinel-filter-severity") as HTMLSelectElement | null)?.value ?? "all";
  const status = (document.getElementById("sentinel-filter-status") as HTMLSelectElement | null)?.value ?? "all";
  const cat = (document.getElementById("sentinel-filter-category") as HTMLSelectElement | null)?.value ?? "all";
  return report.findings.filter((f) => (sev === "all" || f.severity === sev) && (status === "all" || f.status === status) && (cat === "all" || f.category === cat));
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
  const visible = filteredFindings(report);
  if (visible.length === 0) {
    const empty = document.createElement("div");
    empty.className = "workspace-dialog-status";
    empty.textContent = report.findings.length === 0
      ? "No findings from local rules in the analyzed scope. This is not proof the project is secure."
      : "No findings match the current filters.";
    list.appendChild(empty);
    return;
  }
  for (const f of visible) {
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
    if (f.file && onOpenFinding) {
      const openBtn = document.createElement("button");
      openBtn.className = "mini";
      openBtn.textContent = "Open";
      openBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        onOpenFinding?.(f.file as string, f.line, f.column);
      });
      actions.append(openBtn);
    }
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
    row.addEventListener("click", () => { if (f.file && onOpenFinding) onOpenFinding(f.file, f.line, f.column); });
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
  semgrep: "runs locally against source code",
  trivy: "may query vulnerability database depending on mode",
  bandit: "runs locally on Python source files",
  pip_audit: "runs locally in a Python virtual environment",
};

async function runExternalAdapter(id: "npm_audit" | "cargo_audit" | "gitleaks" | "osv_scanner" | "semgrep" | "trivy" | "bandit" | "pip_audit"): Promise<void> {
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

async function exportReport(kind: "json" | "html" | "pdf"): Promise<void> {
  if (!lastReport) { $("sentinel-summary").textContent = "Run a scan before exporting a report."; return; }
  let content: string | Uint8Array<ArrayBuffer>;
  let defaultName: string;
  switch (kind) {
    case "json":
      content = reportToJson(lastReport);
      defaultName = "sentinel-report.json";
      break;
    case "html":
      content = reportToHtml(lastReport);
      defaultName = "sentinel-report.html";
      break;
    case "pdf":
      content = reportToPdfBytes(lastReport);
      defaultName = "sentinel-report.pdf";
      break;
  }
  try {
    const path = await save({ defaultPath: defaultName, filters: [{ name: kind.toUpperCase(), extensions: [kind] }] });
    if (!path) return;
    if (content instanceof Uint8Array) {
      await writeBytes(path, content, true);
    } else {
      await invoke("write_file", { path, contents: content });
    }
    $("sentinel-summary").textContent = `Report exported: ${path}`;
  } catch {
    // Browser fallback
    const blob = content instanceof Uint8Array
      ? new Blob([content], { type: "application/pdf" })
      : new Blob([content], { type: kind === "json" ? "application/json" : "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = defaultName; a.click();
    URL.revokeObjectURL(url);
    $("sentinel-summary").textContent = `Report downloaded as ${defaultName}.`;
  }
}

let wired = false;
let getActiveState: (() => { path: string | null; text: string | null }) | null = null;

export function initSentinel(
  getActive: () => { path: string | null; text: string | null },
  options?: { onOpenFinding?: (file: string, line: number | null, column: number | null) => void },
): void {
  getActiveState = getActive;
  if (options?.onOpenFinding) onOpenFinding = options.onOpenFinding;
  if (wired) return;
  wired = true;
  $("sentinel-close").addEventListener("click", () => ($("sentinel-dialog") as HTMLDialogElement).close());
  $("sentinel-run").addEventListener("click", () => {
    const active = getActiveState?.() ?? { path: null, text: null };
    void runAndRender(active.path, active.text);
  });
  for (const id of ["sentinel-filter-severity", "sentinel-filter-status", "sentinel-filter-category"]) {
    const el = document.getElementById(id);
    if (el) el.addEventListener("change", () => { if (lastReport) render(lastReport); });
  }
  const bind = (id: string, tool: "npm_audit" | "cargo_audit" | "gitleaks" | "osv_scanner" | "semgrep" | "trivy" | "bandit" | "pip_audit") => {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener("click", () => { void runExternalAdapter(tool); });
  };
  bind("sentinel-run-npm-audit", "npm_audit");
  bind("sentinel-run-cargo-audit", "cargo_audit");
  bind("sentinel-run-gitleaks", "gitleaks");
  bind("sentinel-run-osv-scanner", "osv_scanner");
  bind("sentinel-run-semgrep", "semgrep");
  bind("sentinel-run-trivy", "trivy");
  bind("sentinel-run-bandit", "bandit");
  bind("sentinel-run-pip-audit", "pip_audit");
  const jsonBtn = document.getElementById("sentinel-export-json");
  if (jsonBtn) jsonBtn.addEventListener("click", () => { void exportReport("json"); });
  const htmlBtn = document.getElementById("sentinel-export-html");
  if (htmlBtn) htmlBtn.addEventListener("click", () => { void exportReport("html"); });
  const pdfBtn = document.getElementById("sentinel-export-pdf");
  if (pdfBtn) pdfBtn.addEventListener("click", () => { void exportReport("pdf"); });
  void refreshAdapterStatus();
}
