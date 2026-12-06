import type { SentinelFinding, SentinelSeverity } from "../types";
import { makeId } from "../rules/mask";

function sev(s: unknown): SentinelSeverity {
  const v = String(s || "").toLowerCase();
  if (v.includes("critical")) return "critical";
  if (v.includes("high")) return "high";
  if (v.includes("medium") || v.includes("moderate")) return "medium";
  if (v.includes("low")) return "low";
  return "high"; // cargo-audit entries are advisories; default conservatively
}

export function parseCargoAudit(stdout: string): SentinelFinding[] {
  let data: unknown;
  try { data = JSON.parse(stdout); } catch { return []; }
  const root = data as { vulnerabilities?: { list?: unknown[] } };
  const list = Array.isArray(root?.vulnerabilities?.list) ? root.vulnerabilities.list : [];
  const out: SentinelFinding[] = [];
  for (const item of list) {
    const v = item as { advisory?: { id?: string; title?: string; url?: string; severity?: string }; package?: { name?: string; version?: string }; versions?: { patched?: string[] } };
    const id = v?.advisory?.id || "RUSTSEC";
    const name = v?.package?.name || "crate";
    const version = v?.package?.version || "?";
    const title = v?.advisory?.title || `Vulnerable crate: ${name}`;
    const patched = Array.isArray(v?.versions?.patched) ? v.versions.patched.join(", ") : "";
    out.push({
      id: makeId(["cargo-audit", id, name, version]),
      ruleId: "dep.cargo-audit",
      title: `${id}: ${title}`,
      category: "dependencies",
      severity: sev(v?.advisory?.severity),
      confidence: "confirmed",
      file: "Cargo.lock",
      line: null, column: null,
      message: `${name}@${version}. ${v?.advisory?.url || ""}`.trim(),
      impact: "Known vulnerable dependency version may be exploitable depending on usage.",
      remediation: patched ? `Upgrade to a patched version (${patched}).` : "Review the advisory and upgrade the dependency.",
      evidence: `${name}@${version}`,
      source: "local-rule",
      status: "open",
    });
  }
  return out;
}
