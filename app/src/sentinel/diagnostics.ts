import { syntaxTree } from "@codemirror/language";
import type { Diagnostic } from "@codemirror/lint";
import type { EditorState } from "@codemirror/state";
import { scanCode } from "./rules/code";
import { scanConfig } from "./rules/config";
import { scanSecrets } from "./rules/secrets";

// Editor-integrated Sentinel checks must stay cheap: they run on the lint
// path (debounced) while typing. Three guards keep them that way:
//  - a size cap (dialog scans cover large files via the engine instead),
//  - a text-identity cache (lint batches often re-ask for the same doc),
//  - syntax-tree masking: findings inside comments are suppressed for
//    every scan, and findings inside strings are suppressed for code
//    rules. Secrets are still scanned inside strings — that is where
//    hardcoded keys actually live.
// When the incremental parse has not caught up yet, scans fall back to
// the raw text (previous behavior) rather than missing findings entirely.
const MAX_EDITOR_SCAN_CHARS = 256_000;

interface MaskRange {
  from: number;
  to: number;
}

function rangesMatching(state: EditorState, pattern: RegExp): MaskRange[] {
  const ranges: MaskRange[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (!pattern.test(node.name)) return;
      ranges.push({ from: node.from, to: node.to });
      return false;
    },
  });
  return ranges;
}

function blankRanges(text: string, ranges: MaskRange[]): string {
  if (!ranges.length) return text;
  const chars = text.split("");
  for (const range of ranges) {
    for (let index = range.from; index < Math.min(range.to, chars.length); index++) {
      if (chars[index] !== "\n") chars[index] = " ";
    }
  }
  return chars.join("");
}

let cache: { file: string; text: string; diagnostics: Diagnostic[] } | null = null;

export function sentinelDiagnosticsForState(state: EditorState, file: string | null): Diagnostic[] {
  if (!file) return [];
  try {
    const text = state.doc.toString();
    if (text.length > MAX_EDITOR_SCAN_CHARS) return [];
    if (cache && cache.file === file && cache.text === text) return cache.diagnostics;

    const treeComplete = syntaxTree(state).length >= state.doc.length;
    const commentMasked = treeComplete
      ? blankRanges(text, rangesMatching(state, /comment/i))
      : text;
    const codeMasked = treeComplete
      ? blankRanges(text, rangesMatching(state, /comment|string|char|regexp|template/i))
      : text;

    const findings = [
      ...scanSecrets(file, commentMasked),
      ...scanCode(file, codeMasked),
      ...scanConfig(file, commentMasked),
    ];
    const diagnostics = findings.map((f) => {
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

    cache = { file, text, diagnostics };
    return diagnostics;
  } catch {
    // Never break editor diagnostics/highlighting because of a security rule.
    return [];
  }
}
