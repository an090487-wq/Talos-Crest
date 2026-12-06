import { getWindowValue } from "../window-state";
import { runSentinelScan } from "./engine";
import { loadHistory, setSuppression } from "./store";
import type { SentinelFinding, SentinelReport } from "./types";

const $ = (id: string) => document.getElementById(id)!;
let lastActive = { path: null as string | null, text: null as string | null };

function severityLabel(f: SentinelFinding): string {
  return `${f.severity.toUpperCase()} · ${f.confidence} · ${f.category} · ${f.status}`;
}

function render(report: SentinelReport): void {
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
    `Categories: ${cats}. Limitations: ${c.limitations.join(" ")}${delta}`;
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
}
