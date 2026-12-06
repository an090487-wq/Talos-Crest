import type { Diagnostic } from "@codemirror/lint";
import type { EditorState } from "@codemirror/state";
import { scanCode } from "./rules/code";
import { scanConfig } from "./rules/config";
import { scanSecrets } from "./rules/secrets";

export function sentinelDiagnosticsForState(state: EditorState, file: string | null): Diagnostic[] {
  if (!file) return [];
  const text = state.doc.toString();
  // Keep it lightweight: only run local rules on the active file.
  const findings = [...scanSecrets(file, text), ...scanCode(file, text), ...scanConfig(file, text)];
  return findings.map((f) => {
    const from = Math.max(0, Math.min(state.doc.length, f.line ? state.doc.line(Math.min(f.line, state.doc.lines)).from + Math.max(0, (f.column ?? 1) - 1) : 0));
    const to = Math.min(state.doc.length, from + Math.max(1, (f.evidence || " ").length));
    return {
      from,
      to,
      severity: f.severity === "critical" || f.severity === "high" ? "error" : f.severity === "medium" ? "warning" : "info",
      source: "Talos Sentinel",
      message: `${f.title} (${f.confidence}). ${f.remediation}`,
    } as Diagnostic;
  }).slice(0, 100);
}
