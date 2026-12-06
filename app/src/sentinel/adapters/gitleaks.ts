import type { SentinelFinding } from "../types";
import { makeId, maskSecret } from "../rules/mask";

export function parseGitleaks(stdout: string): SentinelFinding[] {
  let data: unknown;
  try { data = JSON.parse(stdout); } catch { return []; }
  const list = Array.isArray(data) ? data : [];
  const out: SentinelFinding[] = [];
  for (const item of list) {
    const v = item as { RuleID?: string; Description?: string; File?: string; StartLine?: number; Match?: string; Secret?: string };
    const rule = v?.RuleID || "gitleaks";
    const file = v?.File || null;
    const line = typeof v?.StartLine === "number" ? v.StartLine : null;
    const secret = String(v?.Secret || v?.Match || "");
    out.push({
      id: makeId(["gitleaks", rule, file, line, maskSecret(secret)]),
      ruleId: `secret.gitleaks.${rule}`,
      title: v?.Description || "Secret detected by Gitleaks",
      category: "secrets",
      severity: "critical",
      confidence: "confirmed",
      file, line, column: null,
      message: `Gitleaks rule ${rule} matched (${maskSecret(secret)}).`,
      impact: "Exposed secrets can be abused for unauthorized access.",
      remediation: "Rotate/revoke the secret and remove it from source/history; use a secret manager.",
      evidence: maskSecret(secret),
      source: "local-rule",
      status: "open",
    });
  }
  return out;
}
