import type { SentinelFinding } from "../types";
import { lineForOffset, makeId } from "./mask";

export function scanConfig(file: string, text: string): SentinelFinding[] {
  const name = file.split(/[\\/]/).pop() ?? file;
  const findings: SentinelFinding[] = [];
  const add = (ruleId: string, title: string, severity: SentinelFinding["severity"], confidence: SentinelFinding["confidence"], index: number, message: string, impact: string, remediation: string) => {
    const pos = lineForOffset(text, index);
    findings.push({ id: makeId([ruleId, file, pos.line]), ruleId, title, category: "configuration", severity, confidence, file, line: pos.line, column: pos.column, message, impact, remediation, evidence: text.slice(index, index + 80).trim(), source: "local-rule", status: "open" });
  };

  if (/^\.env(\.|$)/i.test(name) || name.toLowerCase().endsWith(".env")) {
    const m = /^\s*([A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|KEY|CREDENTIAL)[A-Z0-9_]*)\s*=\s*(.+)\s*$/mi.exec(text);
    if (m && m[2] && !/^\s*(?:$|#|your_|changeme|example)/i.test(m[2])) {
      add("config.env-secret", "Environment file contains a secret-like value", "high", "potential", m.index, "A secret-like value is stored in an env file.", "Env files are often accidentally committed or copied.", "Keep real secrets out of the repo; use a secret manager/OS keychain and commit only a .env.example with placeholders.");
    }
  }

  if (/dockerfile/i.test(name)) {
    const userRoot = /^\s*USER\s+root\s*$/mi.exec(text);
    if (userRoot) add("config.docker-root", "Container runs as root", "medium", "potential", userRoot.index, "Dockerfile sets USER root (or defaults to root).", "Running as root increases impact of a container breakout or app compromise.", "Create and use a non-root user with least privilege.");
    const latest = /^\s*FROM\s+\S+:latest\b/mi.exec(text);
    if (latest) add("config.docker-latest", "Docker image uses floating 'latest' tag", "low", "potential", latest.index, "Base image is pinned to :latest.", "Builds become non-reproducible and may pull vulnerable changes unexpectedly.", "Pin a specific version or digest.");
  }

  if (/docker-compose|compose\.ya?ml/i.test(name)) {
    const priv = /\bprivileged:\s*true\b/i.exec(text);
    if (priv) add("config.compose-privileged", "Privileged container enabled", "high", "potential", priv.index, "docker-compose enables privileged: true.", "Privileged containers weaken isolation and can expose the host.", "Remove privileged mode and grant only specific capabilities if required.");
  }

  return findings;
}
