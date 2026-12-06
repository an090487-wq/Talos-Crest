import type { SentinelFinding } from "../types";
import { lineForOffset, makeId, maskSecret } from "./mask";

interface SecretRule {
  id: string;
  title: string;
  severity: SentinelFinding["severity"];
  confidence: SentinelFinding["confidence"];
  regex: RegExp;
  impact: string;
  remediation: string;
  placeholder?: RegExp;
}

const RULES: SecretRule[] = [
  {
    id: "secret.private-key",
    title: "Private key material detected",
    severity: "critical",
    confidence: "confirmed",
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g,
    impact: "A private key can allow impersonation, decryption, or unauthorized access if exposed.",
    remediation: "Remove the key from source control, rotate it immediately, and load it from a secure secret store or OS keychain.",
  },
  {
    id: "secret.aws-access-key",
    title: "AWS access key ID detected",
    severity: "critical",
    confidence: "potential",
    regex: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g,
    impact: "Cloud credentials can be abused to access or bill cloud resources.",
    remediation: "Rotate the key, revoke unused credentials, and use environment/managed identity instead of hardcoding.",
  },
  {
    id: "secret.github-token",
    title: "GitHub token detected",
    severity: "critical",
    confidence: "confirmed",
    regex: /\b(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
    impact: "A source-control token can expose repositories or allow unauthorized changes.",
    remediation: "Revoke the token, replace it with a scoped short-lived credential, and store it outside the repository.",
  },
  {
    id: "secret.generic-api-key",
    title: "Possible hardcoded secret assignment",
    severity: "high",
    confidence: "potential",
    regex: /\b(api[_-]?key|secret|token|password|passwd|pwd|client[_-]?secret)\b\s*[:=]\s*["'`]([^"'`\n]{8,})["'`]/gi,
    impact: "Hardcoded credentials can leak through source control, logs, or builds.",
    remediation: "Move the value to an environment variable or secret manager; keep only non-secret placeholders in code.",
    placeholder: /^(?:your|example|changeme|replace|dummy|test|sample|todo|null|none|<|%\(|\$\{)/i,
  },
];

function isLikelyPlaceholder(value: string): boolean {
  return /^(?:x+|0+|\.{3,}|<.+>|\$\{.+\}|process\.env\.|import\.meta\.env\.|os\.environ|ENV\[)/i.test(value.trim());
}

export function scanSecrets(file: string, text: string): SentinelFinding[] {
  const findings: SentinelFinding[] = [];
  for (const rule of RULES) {
    rule.regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rule.regex.exec(text))) {
      const raw = match[2] ?? match[1] ?? match[0];
      if (rule.placeholder && rule.placeholder.test(raw)) continue;
      if (isLikelyPlaceholder(raw)) continue;
      const pos = lineForOffset(text, match.index);
      findings.push({
        id: makeId([rule.id, file, pos.line, pos.column, maskSecret(raw)]),
        ruleId: rule.id,
        title: rule.title,
        category: "secrets",
        severity: rule.severity,
        confidence: rule.confidence,
        file,
        line: pos.line,
        column: pos.column,
        message: `${rule.title} (${maskSecret(raw)}).`,
        impact: rule.impact,
        remediation: rule.remediation,
        evidence: maskSecret(raw),
        source: "local-rule",
        status: "open",
      });
    }
  }
  return findings;
}
