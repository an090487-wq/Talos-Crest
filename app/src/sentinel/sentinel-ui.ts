import { getWindowValue } from "../window-state";
import { runSentinelScan } from "./engine";
import type { SentinelFinding, SentinelReport } from "./types";

const $ = (id: string) => document.getElementById(id)!;

function severityLabel(f: SentinelFinding): string {
  return `${f.severity.toUpperCase()} · ${f.confidence} · ${f.category}`;
}

function render(report: SentinelReport): void {
  $("sentinel-summary").textContent =
    `Score ${report.score.score}/100 (${report.score.label}). ${report.score.explanation}`;
  const c = report.coverage;
  const cats = Object.entries(c.categories).map(([k, v]) => `${k}: ${v}`).join("; ");
  $("sentinel-coverage").textContent =
    `Coverage: ${c.filesAnalyzed}/${c.filesDiscovered} analyzed, ${c.filesSkipped} skipped, ${c.filesFailed} failed. ` +
    `Scanners: ${c.scanners.map((s) => `${s.name} [${s.status}${s.version !== "n/a" ? ` ${s.version}` : ""}]`).join(", ")}. ` +
    `Categories: ${cats}. Limitations: ${c.limitations.join(" ")}`;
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
    row.textContent = `[${severityLabel(f)}] ${f.title} — ${loc}. ${f.message} Fix: ${f.remediation}`;
    row.title = f.impact;
    list.appendChild(row);
  }
}

export async function openSentinel(activeFile: string | null, activeText: string | null): Promise<void> {
  const dialog = $("sentinel-dialog") as HTMLDialogElement;
  if (!dialog.open) dialog.showModal();
  await runAndRender(activeFile, activeText);
}

export async function runAndRender(activeFile: string | null, activeText: string | null): Promise<void> {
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
