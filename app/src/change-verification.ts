// Verified-change ledger: compares the diagnostics snapshot taken before an
// edit settles with the one after, so Talos can record what a change fixed
// or introduced. Pure functions only — the editor wiring lives in main.ts
// and persistence in error-chronicle.ts.

export interface DiagnosticSnapshotRow {
  line: number;
  column: number;
  severity: string;
  source: string;
  message: string;
}

export interface VerificationBaseline {
  /** Hash of the document text at baseline time. */
  docHash: string;
  /** Hash of the sorted diagnostic identities at baseline time. */
  signature: string;
  rows: DiagnosticSnapshotRow[];
  capturedAt: number;
}

export interface ChangeDelta {
  fixed: DiagnosticSnapshotRow[];
  introduced: DiagnosticSnapshotRow[];
  unchangedCount: number;
}

/** Small stable string hash (FNV-1a over UTF-16 code units), hex output. */
export function hashText(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

/**
 * Identity of a diagnostic ignoring its position: the same issue moved to a
 * different line by an edit is still the same issue, not a fix + a new bug.
 */
export function diagnosticIdentity(row: DiagnosticSnapshotRow): string {
  return `${row.severity}|${row.source}|${row.message}`;
}

function sortedRows(rows: readonly DiagnosticSnapshotRow[]): DiagnosticSnapshotRow[] {
  return [...rows].sort(
    (a, b) =>
      a.line - b.line ||
      a.column - b.column ||
      a.severity.localeCompare(b.severity) ||
      a.source.localeCompare(b.source) ||
      a.message.localeCompare(b.message),
  );
}

export function diagnosticsSignature(rows: readonly DiagnosticSnapshotRow[]): string {
  return hashText(
    sortedRows(rows)
      .map((row) => `${diagnosticIdentity(row)}@${row.line}:${row.column}`)
      .join("\n"),
  );
}

export function makeBaseline(
  docText: string,
  rows: readonly DiagnosticSnapshotRow[],
  now: number,
): VerificationBaseline {
  return {
    docHash: hashText(docText.slice(0, 200_000)),
    signature: diagnosticsSignature(rows),
    rows: sortedRows(rows),
    capturedAt: now,
  };
}

/** Multiset difference by diagnostic identity (position-insensitive). */
export function computeDelta(
  before: readonly DiagnosticSnapshotRow[],
  after: readonly DiagnosticSnapshotRow[],
): ChangeDelta {
  const pool = new Map<string, DiagnosticSnapshotRow[]>();
  for (const row of before) {
    const key = diagnosticIdentity(row);
    const bucket = pool.get(key) ?? [];
    bucket.push(row);
    pool.set(key, bucket);
  }

  const introduced: DiagnosticSnapshotRow[] = [];
  let unchangedCount = 0;
  for (const row of after) {
    const bucket = pool.get(diagnosticIdentity(row));
    if (bucket && bucket.length > 0) {
      bucket.pop();
      unchangedCount++;
    } else {
      introduced.push(row);
    }
  }
  const fixed: DiagnosticSnapshotRow[] = [];
  for (const bucket of pool.values()) fixed.push(...bucket);

  const byPosition = (a: DiagnosticSnapshotRow, b: DiagnosticSnapshotRow) =>
    a.line - b.line || a.column - b.column || a.message.localeCompare(b.message);
  return {
    fixed: fixed.sort(byPosition),
    introduced: introduced.sort(byPosition),
    unchangedCount,
  };
}

export function summarizeDelta(delta: ChangeDelta): string {
  const parts: string[] = [];
  if (delta.fixed.length) parts.push(`fixed ${delta.fixed.length}`);
  if (delta.introduced.length) parts.push(`introduced ${delta.introduced.length}`);
  if (delta.unchangedCount) parts.push(`${delta.unchangedCount} unchanged`);
  return parts.length ? parts.join(" · ") : "no diagnostic change";
}

function formatRow(prefix: string, row: DiagnosticSnapshotRow): string {
  return `${prefix} [${row.severity}] line ${row.line}: ${row.message} (${row.source})`;
}

/** Bounded human-readable evidence block for Chronicle storage. */
export function formatDeltaEvidence(delta: ChangeDelta, maxChars = 1_600): string {
  const lines: string[] = [];
  for (const row of delta.introduced) lines.push(formatRow("+", row));
  for (const row of delta.fixed) lines.push(formatRow("-", row));
  if (delta.unchangedCount) lines.push(`= ${delta.unchangedCount} diagnostic(s) unchanged`);
  const text = lines.join("\n");
  return text.length <= maxChars ? text : `${text.slice(0, maxChars)}\n… (truncated)`;
}
