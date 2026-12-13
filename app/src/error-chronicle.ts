import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import {
  resolveWorkspacePath,
  sameWorkspaceRoot,
  toWorkspaceRelativePath,
} from "./workspace-paths";

type InvokeFn = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export interface ChronicleObservationRecord {
  id?: number;
}

export interface DiagnosticObservationInput {
  path: string | null;
  source: string;
  message: string;
  line: number;
  column: number;
  excerpt?: string | null;
}

export interface RunFailureInput {
  runId: string;
  language: string;
  path: string | null;
  exitCode?: number | null;
  message?: string | null;
  stderr?: string | null;
  stdout?: string | null;
}

export interface ErrorChronicleOptions {
  invoke?: InvokeFn;
  root?: () => string | null;
  now?: () => number;
  linkWindowMs?: number;
}

interface PendingError {
  id: number;
  root: string;
  key: string;
  relativePath: string | null;
  message: string;
  sourceKind: "diagnostic" | "run" | "build";
  line: number | null;
  createdAt: number;
  linked: Set<string>;
}

interface RunCapture {
  language: string;
  path: string | null;
  stderr: string;
  stdout: string;
  startedAt: number;
  updatedAt: number;
}

const MAX_MESSAGE_CHARS = 1_200;
const MAX_EVIDENCE_CHARS = 1_600;
const MAX_RUN_CAPTURE_CHARS = 4_000;
const MAX_DIAGNOSTIC_KEYS = 512;
const MAX_RUN_KEYS = 128;
const MAX_PENDING_ERRORS = 96;
const MAX_RUN_CAPTURES = 32;
const MAX_CHANGED_PATHS = 32;
const MAX_LINKS_PER_BATCH = 24;
const DEFAULT_LINK_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_RECORD_TTL_MS = 5 * 60 * 1000;
const GATE_CACHE_MS = 15 * 1000;

// The Rust evidence redactor treats any line containing one of these words as
// sensitive. Error messages regularly contain "token" in the benign parser
// sense, so observation text uses plain-language equivalents after real
// secrets have been removed. Evidence written by the indexer keeps the stricter
// rule; this bridge never sends raw source lines.
const SECRET_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\bauthorization\s*:\s*bearer\s+[^\s,;}]+/gi,
  /\bbearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\b(?:api[_-]?key|apikey|private[_-]?key|token|password|passwd|secret)\b\s*[:=]\s*["']?[^\s"',;}\]]+/gi,
  /\bgh[pousr]_[A-Za-z0-9]{16,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
];
const MARKER_NEUTRALIZERS: [RegExp, string][] = [
  [/\bapi[_-]?key\b/gi, "api credential"],
  [/\bprivate[_-]?key\b/gi, "private credential"],
  [/\bauthorization\b/gi, "auth header"],
  [/\bpasswd\b/gi, "credential"],
  [/\bpassword\b/gi, "credential"],
  [/\bsecret\b/gi, "hidden value"],
  [/\btoken\b/gi, "symbol"],
];

function truncate(value: string, max: number): string {
  const characters = Array.from(value);
  if (characters.length <= max) return value;
  return `${characters.slice(0, Math.max(0, max - 1)).join("")}…`;
}

/** Remove obvious secrets and neutralise benign marker words before IPC. */
export function redactChronicleText(value: string | null | undefined, max: number): string {
  if (!value) return "";
  let cleaned = value.replace(/\0/g, "").replace(/\r\n?/g, "\n");
  for (const pattern of SECRET_PATTERNS) cleaned = cleaned.replace(pattern, "[redacted]");
  for (const [pattern, replacement] of MARKER_NEUTRALIZERS) {
    cleaned = cleaned.replace(pattern, replacement);
  }
  return truncate(cleaned, max);
}

function compact(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function fingerprint(value: string): string {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(36);
}

function positiveNumber(value: number): number | null {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
}

function safeSourcePath(value: string | null): string | null {
  if (!value) return null;
  return Array.from(value).length <= 1_024 ? value : null;
}

function tailLines(value: string | null | undefined, count: number): string {
  if (!value) return "";
  return value.split("\n").slice(-count).join("\n");
}

function firstLine(value: string): string {
  return compact(value.split("\n").map((line) => line.trim()).find(Boolean) ?? "");
}

/**
 * Frontend bridge for durable, local error memory. All SQLite work stays in
 * the existing Chronicle IPC commands, which run in `spawn_blocking`; this
 * class only coalesces, bounds, and redacts observations before dispatch.
 */
export class ErrorChronicleBridge {
  private readonly invoke: InvokeFn;
  private readonly getRoot: () => string | null;
  private readonly now: () => number;
  private readonly linkWindowMs: number;
  private readonly recordTtlMs = DEFAULT_RECORD_TTL_MS;
  private readonly seenDiagnostics = new Map<string, number>();
  private readonly seenRuns = new Map<string, number>();
  private gateCache: { root: string; enabled: boolean; checkedAt: number } | null = null;
  private readonly runs = new Map<string, RunCapture>();
  private pending: PendingError[] = [];

  constructor(options: ErrorChronicleOptions = {}) {
    this.invoke = (options.invoke ?? tauriInvoke) as InvokeFn;
    this.getRoot = options.root ?? (() => null);
    this.now = options.now ?? (() => Date.now());
    this.linkWindowMs = options.linkWindowMs ?? DEFAULT_LINK_WINDOW_MS;
  }

  private currentRoot(): string | null {
    const root = this.getRoot();
    return typeof root === "string" && root.trim() ? root : null;
  }

  private async gateRoot(preferredRoot: string | null): Promise<string | null> {
    if (!preferredRoot) return null;
    // chronicle_status is an IPC round-trip; every lint batch used to pay it.
    // Cache the enabled verdict per root briefly (the user can still toggle
    // Chronicle in its dialog; the cache expires within seconds).
    const now = this.now();
    const cached = this.gateCache;
    if (cached && cached.root === preferredRoot && now - cached.checkedAt < GATE_CACHE_MS) {
      if (!cached.enabled) return null;
      const current = this.currentRoot();
      if (current && !sameWorkspaceRoot(current, preferredRoot)) return null;
      return preferredRoot;
    }
    try {
      const status = await this.invoke<{ settings?: { enabled?: boolean } }>("chronicle_status", {
        root: preferredRoot,
      });
      const enabled = status?.settings?.enabled === true;
      this.gateCache = { root: preferredRoot, enabled, checkedAt: this.now() };
      if (!enabled) return null;
      const current = this.currentRoot();
      if (current && !sameWorkspaceRoot(current, preferredRoot)) return null;
      return preferredRoot;
    } catch {
      return null;
    }
  }

  private async observe(
    root: string,
    input: Record<string, unknown>
  ): Promise<ChronicleObservationRecord | null> {
    try {
      return await this.invoke<ChronicleObservationRecord>("chronicle_observe", { root, input });
    } catch {
      // Memory is best-effort; a Chronicle failure must never break editing.
      return null;
    }
  }

  private remember(map: Map<string, number>, key: string, now: number, max: number) {
    map.delete(key);
    map.set(key, now);
    for (const [entry, time] of map) {
      if (now - time > this.recordTtlMs) map.delete(entry);
    }
    while (map.size > max) {
      const oldest = map.keys().next().value;
      if (typeof oldest !== "string") break;
      map.delete(oldest);
    }
  }

  private prune(now: number) {
    // Expire dedupe memory too: without this, an error that was fixed and
    // later recurs is never recorded again (the TTL was effectively dead
    // for repeats, since remember() only sweeps when a new key arrives).
    for (const map of [this.seenDiagnostics, this.seenRuns]) {
      for (const [key, time] of map) {
        if (now - time > this.recordTtlMs) map.delete(key);
      }
    }
    for (const [id, capture] of this.runs) {
      if (now - capture.updatedAt > this.recordTtlMs) this.runs.delete(id);
    }
    while (this.runs.size > MAX_RUN_CAPTURES) {
      const oldest = this.runs.keys().next().value;
      if (typeof oldest !== "string") break;
      this.runs.delete(oldest);
    }
    this.pending = this.pending
      .filter((error) => now - error.createdAt <= this.linkWindowMs)
      .slice(-MAX_PENDING_ERRORS);
  }

  private relativeFromChange(root: string, path: string): string | null {
    const resolved = resolveWorkspacePath(root, path);
    return resolved ? toWorkspaceRelativePath(root, resolved) : null;
  }

  private pathsMatch(errorPath: string, changedPath: string): boolean {
    return errorPath === changedPath || errorPath.startsWith(`${changedPath}/`);
  }

  /** Record the current batch of editor errors once per stable identity. */
  async recordDiagnostics(
    inputs: readonly DiagnosticObservationInput[]
  ): Promise<ChronicleObservationRecord[]> {
    const root = this.currentRoot();
    if (!root || inputs.length === 0) return [];
    const now = this.now();
    this.prune(now);

    const fresh: {
      key: string;
      input: DiagnosticObservationInput;
      relativePath: string | null;
      line: number | null;
      source: string;
      message: string;
    }[] = [];
    for (const input of inputs) {
      const relativePath = toWorkspaceRelativePath(root, input.path);
      const line = positiveNumber(input.line);
      const source = compact(redactChronicleText(input.source || "Unknown source", 120)) || "Unknown source";
      const message = compact(redactChronicleText(input.message, MAX_MESSAGE_CHARS));
      if (!message) continue;
      const key = `diag:${relativePath ?? ""}:${line ?? 0}:${positiveNumber(input.column) ?? 0}:${fingerprint(source)}:${fingerprint(message)}`;
      if (this.seenDiagnostics.has(key)) continue;
      this.remember(this.seenDiagnostics, key, now, MAX_DIAGNOSTIC_KEYS);
      fresh.push({ key, input, relativePath, line, source, message });
    }
    if (fresh.length === 0) return [];

    const enabledRoot = await this.gateRoot(root);
    if (!enabledRoot) return [];

    const records = await Promise.all(fresh.map(async (candidate) => {
      const location = candidate.relativePath
        ? `${redactChronicleText(candidate.relativePath, 1_024)}:${candidate.line ?? "?"}:${positiveNumber(candidate.input.column) ?? "?"} · `
        : "";
      const value = `${location}${candidate.source}: ${candidate.message}`;
      const evidence = redactChronicleText(
        candidate.input.excerpt || candidate.message,
        MAX_EVIDENCE_CHARS
      );
      const observation = await this.observe(enabledRoot, {
        kind: "error_memory",
        predicate: "diagnostic_error",
        value,
        confidence: 0.85,
        status: "verified",
        sourceKind: "diagnostic",
        sourcePath: safeSourcePath(candidate.relativePath),
        line: candidate.line,
        evidence,
      });
      if (typeof observation?.id === "number") {
        this.pending.push({
          id: observation.id,
          root: enabledRoot,
          key: candidate.key,
          relativePath: safeSourcePath(candidate.relativePath),
          message: candidate.message,
          sourceKind: "diagnostic",
          line: candidate.line,
          createdAt: now,
          linked: new Set<string>(),
        });
      }
      return observation;
    }));
    this.pending = this.pending.slice(-MAX_PENDING_ERRORS);
    return records.filter((record): record is ChronicleObservationRecord => record !== null);
  }

  async recordDiagnosticObservation(
    input: DiagnosticObservationInput
  ): Promise<ChronicleObservationRecord | null> {
    const records = await this.recordDiagnostics([input]);
    return records[0] ?? null;
  }

  /** Record a failed program run with a bounded stderr/stdout excerpt. */
  async recordRunFailure(input: RunFailureInput): Promise<ChronicleObservationRecord | null> {
    if (!input.runId) return null;
    const root = this.currentRoot();
    if (!root) return null;
    const now = this.now();
    this.prune(now);
    const key = `run:${input.runId}`;
    if (this.seenRuns.has(key)) return null;
    this.remember(this.seenRuns, key, now, MAX_RUN_KEYS);

    const enabledRoot = await this.gateRoot(root);
    if (!enabledRoot) return null;

    const relativePath = toWorkspaceRelativePath(enabledRoot, input.path);
    const sourcePath = safeSourcePath(relativePath);
    const language = compact(redactChronicleText(input.language || "Program", 80)) || "Program";
    const message = compact(redactChronicleText(input.message, MAX_MESSAGE_CHARS));
    const stderr = redactChronicleText(input.stderr, MAX_EVIDENCE_CHARS);
    const stdoutTail = redactChronicleText(tailLines(input.stdout, 8), 600);
    const evidence = redactChronicleText(
      [message, stderr, stdoutTail ? `[stdout tail]\n${stdoutTail}` : ""]
        .filter(Boolean)
        .join("\n"),
      MAX_EVIDENCE_CHARS
    );
    const exitCode = typeof input.exitCode === "number" && Number.isFinite(input.exitCode)
      ? Math.trunc(input.exitCode)
      : null;
    const codeText = exitCode === null ? "unknown" : String(exitCode);
    const summary = firstLine(stderr) || message || "no error output";
    const location = sourcePath ? ` in ${redactChronicleText(sourcePath, 1_024)}` : "";
    const value = `Run failed (${language}, exit ${codeText})${location}: ${summary}`;

    const observation = await this.observe(enabledRoot, {
      kind: "error_memory",
      predicate: "run_error",
      value,
      confidence: 0.9,
      status: "verified",
      sourceKind: "run",
      sourcePath,
      line: null,
      evidence,
    });
    if (typeof observation?.id === "number") {
      this.pending.push({
        id: observation.id,
        root: enabledRoot,
        key,
        relativePath: sourcePath,
        message: summary,
        sourceKind: "run",
        line: null,
        createdAt: now,
        linked: new Set<string>(),
      });
      this.pending = this.pending.slice(-MAX_PENDING_ERRORS);
    }
    return observation;
  }

  /** Record a failed build the same bounded, redacted way as a failed run. */
  async recordBuildFailure(input: Omit<RunFailureInput, "runId">): Promise<ChronicleObservationRecord | null> {
    const root = this.currentRoot();
    if (!root) return null;
    const now = this.now();
    this.prune(now);

    const enabledRoot = await this.gateRoot(root);
    if (!enabledRoot) return null;

    const relativePath = toWorkspaceRelativePath(enabledRoot, input.path);
    const sourcePath = safeSourcePath(relativePath);
    const language = compact(redactChronicleText(input.language || "Program", 80)) || "Program";
    const message = compact(redactChronicleText(input.message, MAX_MESSAGE_CHARS));
    const stderr = redactChronicleText(input.stderr, MAX_EVIDENCE_CHARS);
    const stdoutTail = redactChronicleText(tailLines(input.stdout, 8), 600);
    const evidence = redactChronicleText(
      [message, stderr, stdoutTail ? `[stdout tail]\n${stdoutTail}` : ""]
        .filter(Boolean)
        .join("\n"),
      MAX_EVIDENCE_CHARS
    );
    const exitCode = typeof input.exitCode === "number" && Number.isFinite(input.exitCode)
      ? Math.trunc(input.exitCode)
      : null;
    const summary = firstLine(stderr) || message || "no error output";
    const location = sourcePath ? ` in ${redactChronicleText(sourcePath, 1_024)}` : "";
    const value = `Build failed (${language}, exit ${exitCode === null ? "unknown" : String(exitCode)})${location}: ${summary}`;

    const observation = await this.observe(enabledRoot, {
      kind: "error_memory",
      predicate: "build_error",
      value,
      confidence: 0.9,
      status: "verified",
      sourceKind: "build",
      sourcePath,
      line: null,
      evidence,
    });
    if (typeof observation?.id === "number") {
      this.pending.push({
        id: observation.id,
        root: enabledRoot,
        key: `build:${now}`,
        relativePath: sourcePath,
        message: summary,
        sourceKind: "build",
        line: null,
        createdAt: now,
        linked: new Set<string>(),
      });
      this.pending = this.pending.slice(-MAX_PENDING_ERRORS);
    }
    return observation;
  }

  /**
   * Record the verified effect of an edit: which diagnostics it fixed and
   * which it introduced. `summary`/`evidence` are pre-formatted by the
   * caller (change-verification.ts) and bounded there; redaction applies
   * again here like every other observation.
   */
  async recordChangeVerification(input: {
    path: string | null;
    summary: string;
    evidence: string;
    fixedCount: number;
    introducedCount: number;
  }): Promise<ChronicleObservationRecord | null> {
    const root = this.currentRoot();
    if (!root) return null;
    this.prune(this.now());

    const enabledRoot = await this.gateRoot(root);
    if (!enabledRoot) return null;

    const relativePath = toWorkspaceRelativePath(enabledRoot, input.path);
    const sourcePath = safeSourcePath(relativePath);
    const summary = compact(redactChronicleText(input.summary, MAX_MESSAGE_CHARS));
    if (!summary) return null;
    const evidence = redactChronicleText(input.evidence, MAX_EVIDENCE_CHARS);
    const location = sourcePath ? ` in ${redactChronicleText(sourcePath, 1_024)}` : "";
    const value = `Verified change${location}: ${summary}`;

    return this.observe(enabledRoot, {
      kind: "error_memory",
      predicate: "verified_change",
      value,
      confidence: 0.9,
      status: "verified",
      sourceKind: "change",
      sourcePath,
      line: null,
      evidence,
    });
  }

  beginRun(id: string, language: string, path: string | null) {
    if (!id) return;
    const now = this.now();
    this.runs.set(id, {
      language,
      path,
      stderr: "",
      stdout: "",
      startedAt: now,
      updatedAt: now,
    });
    this.prune(now);
  }

  captureRunOutput(id: string, stream: string, text: string) {
    const capture = this.runs.get(id);
    if (!capture || !text) return;
    if (stream === "stderr") {
      capture.stderr = truncate(`${capture.stderr}${text}`, MAX_RUN_CAPTURE_CHARS);
    } else if (stream === "stdout") {
      capture.stdout = truncate(`${capture.stdout}${text}`, MAX_RUN_CAPTURE_CHARS);
    } else {
      return;
    }
    capture.updatedAt = this.now();
  }

  async failRun(id: string, message?: string | null, exitCode?: number | null) {
    const capture = this.runs.get(id) ?? {
      language: "Program",
      path: null,
      stderr: "",
      stdout: "",
      startedAt: this.now(),
      updatedAt: this.now(),
    };
    this.runs.set(id, capture);
    return this.recordRunFailure({
      runId: id,
      language: capture.language,
      path: capture.path,
      exitCode,
      message: message ?? null,
      stderr: capture.stderr,
      stdout: capture.stdout,
    });
  }

  async finishRun(id: string, code: number) {
    const capture = this.runs.get(id);
    if (!capture) return null;
    capture.updatedAt = this.now();
    if (code === 0) return null;
    return this.failRun(id, null, code);
  }

  /**
   * Link recent errors to changed files. These are explicitly inferred
   * observations, never claims of proven causality.
   */
  async linkPendingErrorsToChangedPaths(
    root: string,
    paths: readonly string[]
  ): Promise<ChronicleObservationRecord[]> {
    if (!root || paths.length === 0) return [];
    const now = this.now();
    this.prune(now);
    const candidates = this.pending.filter((error) =>
      error.relativePath !== null && sameWorkspaceRoot(error.root, root)
    );
    if (candidates.length === 0) return [];

    const enabledRoot = await this.gateRoot(root);
    if (!enabledRoot || !sameWorkspaceRoot(enabledRoot, root)) return [];

    const changed: string[] = [];
    for (const path of paths.slice(0, MAX_CHANGED_PATHS)) {
      const relative = this.relativeFromChange(root, path);
      if (relative && !changed.includes(relative)) changed.push(relative);
    }
    if (changed.length === 0) return [];

    const observations: ChronicleObservationRecord[] = [];
    outer: for (const error of candidates) {
      for (const relative of changed) {
        if (error.linked.has(relative) || !this.pathsMatch(error.relativePath!, relative)) continue;
        error.linked.add(relative);
        const value = `Possible link: ${error.message} was observed before ${relative} changed (error observation #${error.id}, ${error.sourceKind}).`;
        const observation = await this.observe(enabledRoot, {
          kind: "error_change_link",
          predicate: "error_preceded_change",
          value: redactChronicleText(value, MAX_MESSAGE_CHARS + 300),
          confidence: 0.68,
          status: "inferred",
          sourceKind: "error-link",
          sourcePath: safeSourcePath(relative),
          line: error.line,
          evidence: redactChronicleText(
            `${error.message}\nChanged path: ${relative}\nError observation: ${error.id}`,
            MAX_EVIDENCE_CHARS
          ),
        });
        if (observation) observations.push(observation);
        if (observations.length >= MAX_LINKS_PER_BATCH) break outer;
      }
    }
    return observations;
  }
}
