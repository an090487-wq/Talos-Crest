export type SentinelSeverity = "critical" | "high" | "medium" | "low" | "info";
export type SentinelConfidence = "confirmed" | "potential";
export type SentinelCategory =
  | "source-code"
  | "secrets"
  | "dependencies"
  | "configuration"
  | "coverage";

export type FindingStatus = "open" | "reviewed" | "suppressed";

export interface SentinelFinding {
  id: string;
  ruleId: string;
  title: string;
  category: SentinelCategory;
  severity: SentinelSeverity;
  confidence: SentinelConfidence;
  file: string | null;
  line: number | null;
  column: number | null;
  message: string;
  impact: string;
  remediation: string;
  evidence: string;
  source: "local-rule";
  status: FindingStatus;
}

export interface SentinelCoverage {
  filesDiscovered: number;
  filesAnalyzed: number;
  filesSkipped: number;
  filesFailed: number;
  categories: Record<SentinelCategory, "analyzed" | "not-analyzed" | "unsupported">;
  scanners: { name: string; version: string; status: "active" | "missing" | "unsupported" }[];
  limitations: string[];
  timestamp: string;
}

export interface SentinelScore {
  score: number;
  label: "Excellent" | "Good" | "Needs Improvement" | "Poor" | "Critical";
  breakdown: { severity: SentinelSeverity; count: number; penalty: number }[];
  explanation: string;
}

export interface SentinelReport {
  score: SentinelScore;
  coverage: SentinelCoverage;
  findings: SentinelFinding[];
}
