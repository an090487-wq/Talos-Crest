import type { SentinelFinding } from "../types";
import { makeId } from "../rules/mask";

export function parseTrivy(stdout: string): SentinelFinding[] {
  let data: unknown;
  try { data = JSON.parse(stdout); } catch { return []; }
  const root = data as any;
  const results = Array.isArray(root?.Results) ? root.results : [];
  const out: SentinelFinding[] = [];
  for (const r of results) {
    const vulns = Array.isArray(r?.Vulnerabilities) ? r.Vulnerabilities : [];
    const pkg = r?.Target || r?.Path || "unknown";
    for (const v of vulns) {
      const vi = v as any;
      const id = vi.Vulnerability?.ID || "trivy";
      const title = vi.Vulnerability?.Title || `Vulnerability in ${pkg}`;
      const severity = vi.Vulnerability?.Severity || "unknown";
      const fixedIn = vi.Vulnerability?.FixedInVersion || "Upgrade the vulnerable dependency.";
      out.push({
        id: makeId(["trivy", id, pkg]),
        ruleId: "dep.trivy",
        title: `${id}: ${title}`,
        category: "dependencies",
        severity: severity as "critical" | "high" | "medium" | "low" | "info",
        confidence: "confirmed",
        file: pkg,
        line: null,
        column: null,
        message: `${pkg} affected by ${id}.`,
        impact: "Known vulnerable dependency may be exploitable.",
        remediation: fixedIn,
        evidence: `${pkg}@${vi.InstalledVersion || "unknown"}`,
        source: "local-rule",
        status: "open",
      });
    }
  }
  return out;
}
