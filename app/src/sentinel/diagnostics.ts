import type { Diagnostic } from "@codemirror/lint";
import type { EditorState } from "@codemirror/state";
import { scanCode } from "./rules/code";
import { scanConfig } from "./rules/config";
import { scanSecrets } from "./rules/secrets";

export function sentinelDiagnosticsForState(state: EditorState, file: string | null): Diagnostic[] {
  if (!file) return [];
  try {
    const text = state.doc.toString();
    // Keep it lightweight: only run local rules on the active file.
    const findings = [...scanSecrets(file, text), ...scanCode(file, text), ...scanConfig(file, text)];
    return findings.map((f) => {
      const lineNo = typeof f.line === "number" && f.line >= 1 ? Math.min(f.line, state.doc.lines) : 1;
      const line = state.doc.line(lineNo);
      const from = Math.max(0, Math.min(state.doc.length, line.from + Math.max(0, (f.column ?? 1) - 1)));
      const to = Math.min(state.doc.length, Math.max(from + 1, from + Math.max(1, (f.evidence || " ").length)));
      return {
        from,
        to,
        severity: f.severity === "critical" || f.severity === "high" ? "error" : f.severity === "medium" ? "warning" : "info",
        source: "Talos Sentinel",
        message: `${f.title} (${f.confidence}). ${f.remediation}`,
      } as Diagnostic;
    }).slice(0, 100);
  } catch {
    // Never break editor diagnostics/highlighting because of a security rule.
    return [];
  }
}
