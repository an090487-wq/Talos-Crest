import type { SentinelFinding } from "../types";
import { makeId } from "../rules/mask";

export function parseBandit(stdout: string): SentinelFinding[] {
  let data: unknown;
  try { data = JSON.parse(stdout); } catch { return []; }
  const root = data as { results?: unknown[] } | null;
  const results = Array.isArray(root?.results) ? root.results : [];
  const out: SentinelFinding[] = [];
  for (const r of results) {
    const r2 = r as { location?: { path?: string; line?: number }; test_id?: string; more_info?: string; severity?: string; description?: string } | null;
    const loc = r2?.location || {};
    const file = loc.path || "unknown";
    const line = typeof loc.line === "number" ? loc.line : null;
    const testId = r2?.test_id || "bandit";
    const severity = r2?.severity || "medium";
    const description = typeof r2?.description === "string" ? r2.description : "";
    out.push({
      id: makeId(["bandit", testId, file, line]),
      ruleId: `secret.bandit.${testId}`,
      title: `${testId}: ${description || "Bandit finding"}`,
      category: "source-code",
      severity: severity as "critical" | "high" | "medium" | "low" | "info",
      confidence: "confirmed",
      file,
      line,
      column: null,
      message: description || "Bandit detected a potential security issue.",
      impact: "Potential security vulnerability in Python code.",
      remediation: "Review the finding and apply the recommended fix.",
      evidence: `${testId} in ${file}:${line || "?"}`,
      source: "local-rule",
      status: "open",
    });
  }
  return out;
}
