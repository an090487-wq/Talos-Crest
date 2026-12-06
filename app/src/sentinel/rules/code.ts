import type { SentinelFinding } from "../types";
import { lineForOffset, makeId } from "./mask";

interface CodeRule {
  id: string;
  title: string;
  category: SentinelFinding["category"];
  severity: SentinelFinding["severity"];
  confidence: SentinelFinding["confidence"];
  regex: RegExp;
  message: string;
  impact: string;
  remediation: string;
  file?: RegExp;
}

const RULES: CodeRule[] = [
  {
    id: "code.sql-concat",
    title: "Possible SQL query built from untrusted data",
    category: "source-code",
    severity: "high",
    confidence: "potential",
    regex: /\b(?:SELECT|INSERT|UPDATE|DELETE)\b[\s\S]{0,120}?(?:\+|\$\{|`[^`]*\$\{)/i,
    message: "SQL-like query appears to be concatenated/interpolated.",
    impact: "If user input reaches the query, an attacker may alter the query structure (SQL injection).",
    remediation: "Use parameterized queries/prepared statements and validate input types.",
    file: /\.(js|ts|tsx|jsx|py|php|java|go|rb|cs|sql)$/i,
  },
  {
    id: "code.command-exec",
    title: "Possible command execution sink",
    category: "source-code",
    severity: "high",
    confidence: "potential",
    regex: /\b(?:child_process\.exec\(|execSync\(|os\.system\(|subprocess\.(?:run|Popen|call)\(|Runtime\.getRuntime\(\)\.exec\(|shell_exec\(|passthru\(|system\()/,
    message: "Code executes an OS command.",
    impact: "If arguments include untrusted input, this can lead to command injection.",
    remediation: "Avoid shell execution; use argument-array APIs, strict allowlists, and input validation.",
  },
  {
    id: "code.eval",
    title: "Dynamic code execution",
    category: "source-code",
    severity: "medium",
    confidence: "potential",
    regex: /\b(?:eval\(|new Function\(|setTimeout\(\s*["'`]|setInterval\(\s*["'`])/,
    message: "Dynamic code execution was detected.",
    impact: "Executing dynamic strings can run attacker-controlled code and makes auditing harder.",
    remediation: "Replace with explicit logic, parsers, or a safe dispatcher over allowed operations.",
    file: /\.(js|ts|tsx|jsx|html)$/i,
  },
  {
    id: "code.insecure-random",
    title: "Non-cryptographic randomness used in a security-looking context",
    category: "source-code",
    severity: "medium",
    confidence: "potential",
    regex: /\b(?:Math\.random\(\)|random\.random\(\))\b[\s\S]{0,80}\b(?:token|secret|key|otp|nonce|password|session)\b|\b(?:token|secret|key|otp|nonce|password|session)\b[\s\S]{0,80}\b(?:Math\.random\(\)|random\.random\(\))/i,
    message: "Math/random() appears near a security-sensitive name.",
    impact: "Non-cryptographic RNGs can be predictable for tokens or secrets.",
    remediation: "Use crypto.getRandomValues / crypto.randomUUID / secrets.token_urlsafe or platform CSPRNG APIs.",
  },
  {
    id: "code.path-traversal",
    title: "Possible path traversal sink",
    category: "source-code",
    severity: "medium",
    confidence: "potential",
    regex: /\b(?:readFileSync|readFile|writeFileSync|writeFile|open\()\s*\([^)]*(?:\+|\$\{|req\.|params\.|query\.|input|user)/,
    message: "File path appears to be constructed from variable/input data.",
    impact: "Unvalidated paths can allow reading or writing outside the intended directory.",
    remediation: "Normalize paths, enforce a base directory allowlist, and reject `..`/absolute escapes.",
  },
];

export function scanCode(file: string, text: string): SentinelFinding[] {
  const out: SentinelFinding[] = [];
  for (const rule of RULES) {
    if (rule.file && !rule.file.test(file)) continue;
    rule.regex.lastIndex = 0;
    const match = rule.regex.exec(text);
    if (!match) continue;
    const pos = lineForOffset(text, match.index);
    out.push({
      id: makeId([rule.id, file, pos.line, pos.column]),
      ruleId: rule.id,
      title: rule.title,
      category: rule.category,
      severity: rule.severity,
      confidence: rule.confidence,
      file,
      line: pos.line,
      column: pos.column,
      message: rule.message,
      impact: rule.impact,
      remediation: rule.remediation,
      evidence: match[0].slice(0, 120),
      source: "local-rule",
      status: "open",
    });
  }
  return out;
}
