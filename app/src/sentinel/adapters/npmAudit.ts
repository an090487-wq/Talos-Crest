import type { SentinelFinding, SentinelSeverity } from "../types";
import { makeId } from "../rules/mask";

function sevFromNpm(sev: unknown): SentinelSeverity {
  const s = String(sev || "").toLowerCase();
  if (s === "critical") return "critical";
  if (s === "high") return "high";
  if (s === "moderate" || s === "medium") return "medium";
  if (s === "low") return "low";
  return "info";
}

export function parseNpmAudit(stdout: string): SentinelFinding[] {
  let data: unknown;
  try { data = JSON.parse(stdout); } catch { return []; }
  const root = data as { vulnerabilities?: Record<string, unknown> } | null;
  const vulns = root?.vulnerabilities && typeof root.vulnerabilities === "object" ? root.vulnerabilities : {};
  const out: SentinelFinding[] = [];
  for (const [name, value] of Object.entries(vulns)) {
    const v = value as { via?: unknown[]; range?: string; severity?: string; fix?: { name?: string; version?: string } };
    const via = Array.isArray(v?.via) ? v.via : [];
    const first = (via.find((x) => x && typeof x === "object") || {}) as { title?: string; url?: string; severity?: string };
    const title = typeof first.title === "string" ? first.title : `Vulnerable dependency: ${name}`;
    const url = typeof first.url === "string" ? first.url : "";
    const range = typeof v?.range === "string" ? v.range : "";
    const fix = v?.fix?.name ? `Update to ${v.fix.name}@${v.fix.version ?? "patched"}.` : "Review npm audit advice and upgrade to a patched version.";
    out.push({
      id: makeId(["npm-audit", name, title, range]),
      ruleId: "dep.npm-audit",
      title,
      category: "dependencies",
      severity: sevFromNpm(v?.severity ?? first.severity),
      confidence: "confirmed",
      file: "package.json",
      line: null,
      column: null,
      message: `${name} (${range || "affected range unknown"}). ${url}`.trim(),
      impact: "Known vulnerable dependency versions may be exploitable depending on usage.",
      remediation: fix,
      evidence: `${name}@${range || "?"}`,
      source: "local-rule",
      status: "open",
    });
  }
  return out;
}
