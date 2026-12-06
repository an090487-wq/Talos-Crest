import type { SentinelFinding } from "../types";
import { makeId } from "./mask";

export function scanDependencyManifest(file: string, text: string): SentinelFinding[] {
  const name = file.split(/[\\/]/).pop() ?? file;
  const findings: SentinelFinding[] = [];
  if (name === "package.json") {
    try {
      const pkg = JSON.parse(text) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      for (const section of ["dependencies", "devDependencies"] as const) {
        for (const [dep, version] of Object.entries(pkg[section] ?? {})) {
          if (version === "*" || version === "latest" || version.startsWith("git+")) {
            findings.push({
              id: makeId(["dep.floating", file, section, dep, version]),
              ruleId: "dep.floating-version",
              title: "Dependency uses a floating or non-pinned version",
              category: "dependencies",
              severity: "low",
              confidence: "confirmed",
              file,
              line: null,
              column: null,
              message: `${dep} (${section}) uses "${version}".`,
              impact: "Floating versions make builds non-reproducible and can pull unexpected or vulnerable changes.",
              remediation: "Pin an explicit version and commit a lockfile; upgrade deliberately.",
              evidence: `${dep}: ${version}`,
              source: "local-rule",
              status: "open",
            });
          }
        }
      }
    } catch {
      // invalid JSON; ignore
    }
  }
  return findings;
}
