import type { SentinelFinding, SentinelReport } from "./types";

const SUPPRESS_KEY = "talos.sentinel.suppressions.v1";
const HISTORY_KEY = "talos.sentinel.history.v1";

type SuppressMap = Record<string, { status: "reviewed" | "suppressed"; reason?: string; at: string }>;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}

export function findingKey(f: SentinelFinding): string {
  return [f.ruleId, f.file ?? "", f.line ?? "", f.evidence].join("|");
}

export function loadSuppressions(): SuppressMap {
  return readJson<SuppressMap>(SUPPRESS_KEY, {});
}

export function setSuppression(f: SentinelFinding, status: "reviewed" | "suppressed" | "open", reason?: string): void {
  const map = loadSuppressions();
  const key = findingKey(f);
  if (status === "open") delete map[key];
  else map[key] = { status, reason, at: new Date().toISOString() };
  writeJson(SUPPRESS_KEY, map);
}

export function applySuppressions(findings: SentinelFinding[]): SentinelFinding[] {
  const map = loadSuppressions();
  return findings.map((f) => {
    const hit = map[findingKey(f)];
    return hit ? { ...f, status: hit.status } : f;
  });
}

export interface ScanHistoryEntry {
  at: string;
  score: number;
  label: string;
  openFindings: number;
  filesAnalyzed: number;
  filesDiscovered: number;
}

export function loadHistory(): ScanHistoryEntry[] {
  return readJson<ScanHistoryEntry[]>(HISTORY_KEY, []);
}

export function recordHistory(report: SentinelReport): void {
  const history = loadHistory();
  const entry: ScanHistoryEntry = {
    at: report.coverage.timestamp,
    score: report.score.score,
    label: report.score.label,
    openFindings: report.findings.filter((f) => f.status === "open").length,
    filesAnalyzed: report.coverage.filesAnalyzed,
    filesDiscovered: report.coverage.filesDiscovered,
  };
  history.unshift(entry);
  writeJson(HISTORY_KEY, history.slice(0, 20));
}
