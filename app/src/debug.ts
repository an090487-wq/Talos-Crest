// Python debugger client (Debug Adapter Protocol over the Rust dap
// transport). The backend owns the debugpy adapter process; this module
// owns DAP semantics: launch, breakpoints, stepping, stack frames, and
// locals rendering into the Debug Console channel.

import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";

const MESSAGE_EVENT = "talos://dap-message";
const EXIT_EVENT = "talos://dap-exit";
const REQUEST_TIMEOUT_MS = 20_000;

export type DebugUiState = "none" | "running" | "stopped";

export interface DebugHost {
  appendOutput(text: string, tone?: "err" | "ok" | "dim" | ""): void;
  showLocation(path: string, line: number, column: number): void | Promise<void>;
  setState(state: DebugUiState): void;
  breakpointsByPath(): Record<string, number[]>;
  onBreakpointVerified(path: string, line: number, verified: boolean): void;
  status(text: string): void;
}

interface DapMessage {
  type?: string;
  seq?: number;
  request_seq?: number;
  command?: string;
  success?: boolean;
  message?: string;
  event?: string;
  body?: Record<string, unknown>;
}

interface StoppedInfo {
  threadId: number;
  reason: string;
}

let host: DebugHost | null = null;
let sessionId: number | null = null;
let sequence = 0;
let pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: number }>();
let initializedResolve: (() => void) | null = null;
let initializedPromise: Promise<void> | null = null;
let stoppedInfo: StoppedInfo | null = null;
let exitCode: number | null = null;
let listenersInstalled = false;

function setUiState(state: DebugUiState): void {
  host?.setState(state);
}

export function isDebugging(): boolean {
  return sessionId !== null;
}

function installListeners(): void {
  if (listenersInstalled) return;
  listenersInstalled = true;
  void listen<{ session: number; message: DapMessage }>(MESSAGE_EVENT, (event) => {
    if (event.payload.session !== sessionId) return;
    void handleMessage(event.payload.message);
  }).catch((error) => console.error("dap listener failed", error));
  void listen<{ session: number; reason: string }>(EXIT_EVENT, (event) => {
    if (event.payload.session !== sessionId) return;
    sessionId = null;
    for (const entry of pending.values()) {
      window.clearTimeout(entry.timer);
      entry.reject(new Error("Debug adapter exited."));
    }
    pending.clear();
    stoppedInfo = null;
    initializedPromise = null;
    initializedResolve = null;
    setUiState("none");
    host?.appendOutput(`— debugger stopped (${event.payload.reason})\n`, "dim");
    host?.showLocation("", 0, 0);
  }).catch((error) => console.error("dap listener failed", error));
}

async function handleMessage(message: DapMessage): Promise<void> {
  if (message.type === "response" && typeof message.request_seq === "number") {
    const entry = pending.get(message.request_seq);
    if (!entry) return;
    pending.delete(message.request_seq);
    window.clearTimeout(entry.timer);
    if (message.success) entry.resolve(message.body ?? null);
    else entry.reject(new Error(message.message || `${message.command ?? "request"} failed`));
    return;
  }
  if (message.type !== "event" || !message.event) return;
  const body = (message.body ?? {}) as Record<string, unknown>;
  switch (message.event) {
    case "output": {
      if (body.category === "telemetry") break;
      const text = typeof body.output === "string" ? body.output : "";
      if (text) host?.appendOutput(text, body.category === "stderr" ? "err" : body.category === "console" ? "dim" : "");
      break;
    }
    case "initialized":
      initializedResolve?.();
      break;
    case "stopped":
      stoppedInfo = {
        threadId: typeof body.threadId === "number" ? body.threadId : 1,
        reason: typeof body.reason === "string" ? body.reason : "stopped",
      };
      setUiState("stopped");
      await showStoppedLocation();
      break;
    case "exited":
      exitCode = typeof body.exitCode === "number" ? body.exitCode : null;
      break;
    case "terminated":
      host?.appendOutput(`— program finished${exitCode !== null ? ` (exit ${exitCode})` : ""}\n`, "dim");
      host?.status("Debugger stopped.");
      void stopDebugSession();
      break;
    default:
      break;
  }
}

function request(command: string, args?: Record<string, unknown>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<unknown> {
  if (sessionId === null) return Promise.reject(new Error("No debug session."));
  const seq = ++sequence;
  const session = sessionId;
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pending.delete(seq);
      reject(new Error(`${command} timed out`));
    }, timeoutMs);
    pending.set(seq, { resolve, reject, timer });
    void invoke("dap_send", {
      session,
      message: { seq, type: "request", command, arguments: args ?? {} },
    }).catch((error) => {
      window.clearTimeout(timer);
      pending.delete(seq);
      reject(error instanceof Error ? error : new Error(String(error)));
    });
  });
}

interface DapFrame {
  id: number;
  name: string;
  source?: { path?: string };
  line?: number;
  column?: number;
}

async function showStoppedLocation(): Promise<void> {
  if (!stoppedInfo || !host) return;
  const frames = (await request("stackTrace", { threadId: stoppedInfo.threadId, startFrame: 0, levels: 1 })
    .catch(() => null)) as { stackFrames?: DapFrame[] } | null;
  const frame = frames?.stackFrames?.[0];
  if (!frame?.source?.path || typeof frame.line !== "number") return;
  const column = typeof frame.column === "number" ? frame.column : 1;
  host.appendOutput(`⏸ ${stoppedInfo.reason} at ${frame.source.path}:${frame.line}\n`, "dim");
  host.status(`Stopped at ${frame.source.path.split(/[\\/]/).pop() ?? frame.source.path}:${frame.line}`);
  await host.showLocation(frame.source.path, frame.line, column);
  await renderLocals(frame.id);
}

interface DapVariable {
  name: string;
  value?: string;
  type?: string;
  variablesReference?: number;
}

async function renderVariableLines(reference: number, depth: number, lines: string[]): Promise<void> {
  if (depth > 2 || lines.length > 80) return;
  const result = (await request("variables", { variablesReference: reference, count: 100 })
    .catch(() => null)) as { variables?: DapVariable[] } | null;
  const variables = result?.variables ?? [];
  const indent = "  ".repeat(depth);
  for (const variable of variables) {
    if (variable.name.startsWith("__")) continue;
    const type = variable.type ? ` : ${variable.type}` : "";
    const value = typeof variable.value === "string" ? variable.value.slice(0, 120) : "";
    lines.push(`${indent}${variable.name}${type} = ${value}`);
    if (variable.variablesReference && depth < 2) {
      await renderVariableLines(variable.variablesReference, depth + 1, lines);
    }
    if (lines.length > 80) return;
  }
}

async function renderLocals(frameId: number): Promise<void> {
  if (!host) return;
  const scopes = (await request("scopes", { frameId }).catch(() => null)) as {
    scopes?: { name: string; variablesReference: number }[];
  } | null;
  const lines: string[] = [];
  for (const scope of scopes?.scopes ?? []) {
    lines.push(`${scope.name}:`);
    await renderVariableLines(scope.variablesReference, 1, lines);
  }
  if (lines.length) host.appendOutput(`${lines.join("\n")}\n`, "");
}

export async function syncBreakpointsForFile(path: string): Promise<void> {
  if (!host || sessionId === null) return;
  const lines = host.breakpointsByPath()[path] ?? [];
  try {
    const result = (await request("setBreakpoints", {
      source: { path },
      breakpoints: lines.map((line) => ({ line })),
      lines,
      sourceModified: false,
    })) as { breakpoints?: { verified?: boolean; line?: number }[] } | null;
    const breakpoints = result?.breakpoints ?? [];
    lines.forEach((line, index) => {
      host?.onBreakpointVerified(path, line, Boolean(breakpoints[index]?.verified));
    });
  } catch {
    // Breakpoints sync is best-effort; the run continues without them.
  }
}

async function syncAllBreakpoints(): Promise<void> {
  if (!host) return;
  for (const path of Object.keys(host.breakpointsByPath())) {
    await syncBreakpointsForFile(path);
  }
}

export interface StartPythonDebugOptions {
  program: string;
  args?: string[];
  cwd?: string | null;
}

export async function startPythonDebug(
  debugHost: DebugHost,
  options: StartPythonDebugOptions,
): Promise<void> {
  host = debugHost;
  installListeners();
  if (sessionId !== null) await stopDebugSession();
  host.status("Preparing the Python debugger (one-time setup if needed)…");
  setUiState("running");
  try {
    sessionId = await invoke<number>("dap_start", { root: options.cwd ?? null });
  } catch (error) {
    sessionId = null;
    setUiState("none");
    host.appendOutput(`Could not start the debugger: ${String(error)}\n`, "err");
    host.status(`Debugger failed to start: ${String(error)}`);
    return;
  }
  sequence = 0;
  pending.clear();
  stoppedInfo = null;
  exitCode = null;
  initializedPromise = new Promise<void>((resolve) => {
    initializedResolve = resolve;
  });
  try {
    await request("initialize", {
      adapterID: "python",
      pathFormat: "path",
      linesStartAt1: true,
      columnsStartAt1: true,
      supportsVariableType: true,
    });
    const launch = request("launch", {
      program: options.program,
      args: options.args ?? [],
      cwd: options.cwd ?? undefined,
      stopOnEntry: false,
      console: "internalConsole",
      justMyCode: true,
    }, 30_000).catch((error) => {
      host?.appendOutput(`Launch failed: ${error instanceof Error ? error.message : String(error)}\n`, "err");
      return null;
    });
    await initializedPromise;
    await syncAllBreakpoints();
    await request("configurationDone", {}).catch(() => undefined);
    await launch;
    host.appendOutput(`▶ debugging ${options.program}\n`, "dim");
  } catch (error) {
    host.appendOutput(`Debugger setup failed: ${error instanceof Error ? error.message : String(error)}\n`, "err");
    await stopDebugSession();
  }
}

async function stepControl(command: string): Promise<void> {
  if (!stoppedInfo || sessionId === null) return;
  const threadId = stoppedInfo.threadId;
  stoppedInfo = null;
  setUiState("running");
  host?.showLocation("", 0, 0);
  try {
    await request(command, { threadId });
  } catch (error) {
    host?.status(`Debug ${command} failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function continueDebug(): Promise<void> {
  return stepControl("continue");
}

export function stepOverDebug(): Promise<void> {
  return stepControl("next");
}

export function stepInDebug(): Promise<void> {
  return stepControl("stepIn");
}

export function stepOutDebug(): Promise<void> {
  return stepControl("stepOut");
}

export async function stopDebugSession(): Promise<void> {
  const session = sessionId;
  sessionId = null;
  stoppedInfo = null;
  initializedPromise = null;
  initializedResolve = null;
  for (const entry of pending.values()) {
    window.clearTimeout(entry.timer);
    entry.reject(new Error("Debug session stopped."));
  }
  pending.clear();
  setUiState("none");
  host?.showLocation("", 0, 0);
  if (session !== null) {
    await invoke("dap_send", {
      session,
      message: { seq: ++sequence, type: "request", command: "disconnect", arguments: { terminateDebuggee: true } },
    }).catch(() => undefined);
    await invoke("dap_stop", { session }).catch(() => undefined);
  }
}
