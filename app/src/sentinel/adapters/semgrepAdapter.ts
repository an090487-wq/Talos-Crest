import type { SentinelFinding } from "../types";
import { makeId } from "../rules/mask";

export function parseSemgrep(stdout: string): SentinelFinding[] {
  let data: unknown;
  try { data = JSON.parse(stdout); } catch { return []; }
  const root = data as { matches?: unknown[] } | null;
  const matches = Array.isArray(root?.matches) ? root.matches : [];
  const out: SentinelFinding[] = [];
  for (const m of matches) {
    const m2 = m as { rule?: { of?: string; description?: string; tags?: string[] }; path?: { file?: string; start?: { line?: number } }; metadata?: { severity?: string } };
    const rule = m2?.rule || {};
    const desc = typeof rule.description === "string" ? rule.description : "Semgrep match";
    const severity = rule.tags && rule.tags.includes("security.severity.critical") ? "critical"
      : rule.tags && rule.tags.includes("security.severity.high") ? "high"
      : rule.tags && rule.tags.includes("security.severity.medium") ? "medium"
      : rule.tags && rule.tags.includes("security.severity.low") ? "low"
      : "info";
    const file = m2?.path?.file ?? "unknown";
    const line = typeof m2?.path?.start?.line === "number" ? m2.path.start.line : null;
    out.push({
      id: makeId(["semgrep", file, line, desc]),
      ruleId: "dep.semgrep",
      title: desc,
      category: "source-code",
      severity: severity as "critical" | "high" | "medium" | "low" | "info",
      confidence: "confirmed",
      file,
      line,
      column: null,
      message: desc,
      impact: "Potential security issue detected by Semgrep rule.",
      remediation: "Review the rule description and apply the recommended fix.",
      evidence: desc,
      source: "local-rule",
      status: "open",
    });
  }
  return out;
}
