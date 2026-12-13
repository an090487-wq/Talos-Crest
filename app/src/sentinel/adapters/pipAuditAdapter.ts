import type { SentinelFinding, SentinelSeverity } from "../types";
import { makeId } from "../rules/mask";

function sevPip(sev: unknown): SentinelSeverity {
  const s = String(sev || "").toLowerCase();
  if (s === "critical") return "critical";
  if (s === "high") return "high";
  if (s === "medium") return "medium";
  if (s === "low") return "low";
  return "info";
}

export function parsePipAudit(stdout: string): SentinelFinding[] {
  let data: unknown;
  try { data = JSON.parse(stdout); } catch { return []; }
  const root = data as { vulnerabilities?: Record<string, unknown> } | null;
  const vulns = root?.vulnerabilities && typeof root.vulnerabilities === "object" ? root.vulnerabilities : {};
  const out: SentinelFinding[] = [];
  for (const [name, value] of Object.entries(vulns)) {
    const v = value as { id?: string; advisory_url?: string; severity?: string; fixed_in?: string; title?: string } | null;
    const id = v?.id || name;
    const title = typeof v?.title === "string" ? v.title : `Vulnerable package: ${name}`;
    const severity = v?.severity || "medium";
    const fixedIn = v?.fixed_in ? `Upgrade to ${v.fixed_in}.` : "Review the advisory and upgrade.";
    out.push({
      id: makeId(["pip-audit", name, id]),
      ruleId: "dep.pip-audit",
      title,
      category: "dependencies",
      severity: sevPip(severity),
      confidence: "confirmed",
      file: "requirements.txt",
      line: null,
      column: null,
      message: `${name} (${id}). ${v?.advisory_url || ""}`.trim(),
      impact: "Known vulnerable Python package may be exploitable.",
      remediation: fixedIn,
      evidence: `${name}@${id || "?"}`,
      source: "local-rule",
      status: "open",
    });
  }
  return out;
}
