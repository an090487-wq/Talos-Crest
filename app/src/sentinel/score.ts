import type { SentinelCoverage, SentinelFinding, SentinelScore, SentinelSeverity } from "./types";

const WEIGHTS: Record<SentinelSeverity, number> = {
  critical: 25,
  high: 12,
  medium: 5,
  low: 2,
  info: 0,
};

const CONFIDENCE_FACTOR = { confirmed: 1, potential: 0.6 } as const;

export function classifyScore(score: number): SentinelScore["label"] {
  if (score >= 90) return "Excellent";
  if (score >= 75) return "Good";
  if (score >= 50) return "Needs Improvement";
  if (score >= 25) return "Poor";
  return "Critical";
}

/**
 * Transparent score:
 * - Start at 100.
 * - Subtract weighted penalties per open finding (confirmed > potential).
 * - Cap penalty per severity bucket to avoid a single noisy class zeroing score alone.
 * - Apply a small coverage penalty when files were skipped/failed (unknown risk).
 * Score is a risk signal, NOT proof of security.
 */
export function computeScore(findings: SentinelFinding[], coverage: SentinelCoverage): SentinelScore {
  const open = findings.filter((f) => f.status === "open");
  const bySeverity: SentinelSeverity[] = ["critical", "high", "medium", "low", "info"];
  const breakdown = bySeverity.map((severity) => {
    const count = open.filter((f) => f.severity === severity).length;
    const raw = open
      .filter((f) => f.severity === severity)
      .reduce((sum, f) => sum + WEIGHTS[severity] * CONFIDENCE_FACTOR[f.confidence], 0);
    const cap = severity === "critical" ? 75 : severity === "high" ? 50 : severity === "medium" ? 30 : 15;
    return { severity, count, penalty: Math.min(cap, Math.round(raw)) };
  });
  const findingPenalty = breakdown.reduce((sum, b) => sum + b.penalty, 0);
  const coverageGap = coverage.filesDiscovered > 0
    ? (coverage.filesSkipped + coverage.filesFailed) / coverage.filesDiscovered
    : 0;
  const coveragePenalty = Math.min(15, Math.round(coverageGap * 15));
  const score = Math.max(0, Math.min(100, 100 - findingPenalty - coveragePenalty));
  const explanation =
    `Started at 100. Subtracted ${findingPenalty} point(s) for ${open.length} open finding(s) (critical=25, high=12, medium=5, low=2, info=0; potential findings count as 60%). ` +
    `Subtracted ${coveragePenalty} coverage-risk point(s) for skipped/failed files. ` +
    `This is a local risk signal based on analyzed files only; it does not prove the project is secure.`;
  return { score, label: classifyScore(score), breakdown, explanation };
}
