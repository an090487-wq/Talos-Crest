import type { SentinelFinding } from "../types";
import { makeId } from "../rules/mask";

export function parseOsvScanner(stdout: string): SentinelFinding[] {
  let data: unknown;
  try { data = JSON.parse(stdout); } catch { return []; }
  const root = data as { results?: unknown[] };
  const results = Array.isArray(root?.results) ? root.results : [];
  const out: SentinelFinding[] = [];
  for (const r of results) {
    const res = r as { source?: { path?: string }; packages?: unknown[] };
    const source = res?.source?.path || "dependency manifest";
    for (const p of (Array.isArray(res?.packages) ? res.packages : [])) {
      const pkg = p as { package?: { name?: string; version?: string }; vulnerabilities?: unknown[] };
      const name = pkg?.package?.name || "package";
      const version = pkg?.package?.version || "?";
      for (const vuln of (Array.isArray(pkg?.vulnerabilities) ? pkg.vulnerabilities : [])) {
        const v = vuln as { id?: string; summary?: string; details?: string };
        const id = v?.id || "OSV";
        out.push({
          id: makeId(["osv", id, name, version, source]),
          ruleId: "dep.osv",
          title: `${id}: ${v?.summary || `Vulnerability in ${name}`}`,
          category: "dependencies",
          severity: "high",
          confidence: "confirmed",
          file: source, line: null, column: null,
          message: `${name}@${version} affected by ${id}.`,
          impact: "Known vulnerable dependency version may be exploitable depending on usage.",
          remediation: "Upgrade to a patched version recommended by the advisory.",
          evidence: `${name}@${version}`,
          source: "local-rule",
          status: "open",
        });
      }
    }
  }
  return out;
}
