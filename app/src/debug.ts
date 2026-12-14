// Debug Adapter Protocol client shared by the Python (debugpy) and
// Node.js (js-debug) adapters. The backend owns the adapter processes
// and TCP framing (`dap_start`/`dap_connect`/`dap_send`/`dap_stop` in
// Rust); this module owns DAP semantics: launch, breakpoints, stepping,
// stack frames, and locals rendering into the Debug Console channel.
//
// js-debug launches through a parent session that asks the client to
// open a child session against the same adapter port (`startDebugging`
// request). This client implements that handshake: the child session
// carries breakpoints, stopped events, stack traces, and variables,
// while the parent session is only used for setup and teardown.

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
  arguments?: Record<string, unknown>;
}

interface StoppedInfo {
  session: number;
  threadId: number;
  reason: string;
}

interface DapStartInfo {
  session: number;
  port: number;
}

let host: DebugHost | null = null;
// The adapter-owning session returned by dap_start.
let parentSession: number | null = null;
// Extra connections to the same adapter (js-debug child sessions).
const childSessions = new Set<number>();
let adapterPort: number | null = null;
let sequence = 0;
let pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: number }>();
const initializedSessions = new Set<number>();
const initializedWaiters = new Map<number, () => void>();
const breakpointIds = new Map<number, { path: string; line: number }>();
let stoppedInfo: StoppedInfo | null = null;
let exitCode: number | null = null;
let listenersInstalled = false;

function setUiState(state: DebugUiState): void {
  host?.setState(state);
}

export function isDebugging(): boolean {
  return parentSession !== null || childSessions.size > 0;
}

function isKnownSession(session: number): boolean {
  return session === parentSession || childSessions.has(session);
}

function controlSession(): number | null {
  if (stoppedInfo) return stoppedInfo.session;
  const child = childSessions.values().next();
  return child.done ? parentSession : child.value;
}

function installListeners(): void {
  if (listenersInstalled) return;
  listenersInstalled = true;
  void listen<{ session: number; message: DapMessage }>(MESSAGE_EVENT, (event) => {
    if (!isKnownSession(event.payload.session)) return;
    void handleMessage(event.payload.session, event.payload.message);
  }).catch((error) => console.error("dap listener failed", error));
  void listen<{ session: number; reason: string }>(EXIT_EVENT, (event) => {
    const session = event.payload.session;
    if (!isKnownSession(session)) return;
    childSessions.delete(session);
    for (const [key, entry] of pending) {
      if (key.startsWith(`${session}:`)) {
        window.clearTimeout(entry.timer);
        entry.reject(new Error("Debug adapter exited."));
        pending.delete(key);
      }
    }
    if (session !== parentSession) return;
    if (childSessions.size > 0) {
      // The js-debug parent launcher session ends once a child session
      // owns the debug target; the child remains authoritative.
      parentSession = null;
      return;
    }
    parentSession = null;
    adapterPort = null;
    stoppedInfo = null;
    initializedSessions.clear();
    initializedWaiters.clear();
    breakpointIds.clear();
    setUiState("none");
    host?.appendOutput(`— debugger stopped (${event.payload.reason})\n`, "dim");
    host?.showLocation("", 0, 0);
  }).catch((error) => console.error("dap listener failed", error));
}

function waitForInitialized(session: number): Promise<void> {
  if (initializedSessions.has(session)) return Promise.resolve();
  return new Promise<void>((resolve) => {
    initializedWaiters.set(session, resolve);
  });
}

async function respondToAdapterRequest(
  session: number,
  message: DapMessage,
  success: boolean,
  body?: Record<string, unknown>,
  failureMessage?: string,
): Promise<void> {
  try {
    await invoke("dap_send", {
      session,
      message: {
        seq: ++sequence,
        type: "response",
        request_seq: message.seq ?? 0,
        command: message.command ?? "",
        success,
        ...(failureMessage ? { message: failureMessage } : {}),
        body: body ?? {},
      },
    });
  } catch {
    // Adapter may already be gone; nothing useful to do.
  }
}

/**
 * js-debug's parent session asks the client to start a child debug
 * session (new connection to the same adapter port) with the given
 * configuration. Open it, run its launch handshake, sync breakpoints,
 * then acknowledge the parent.
 */
async function handleStartDebugging(
  parent: number,
  message: DapMessage,
): Promise<void> {
  const args = (message.arguments ?? {}) as {
    request?: string;
    configuration?: Record<string, unknown>;
  };
  const configuration = args.configuration ?? {};
  try {
    if (adapterPort === null) throw new Error("debug adapter port is unknown");
    const child = await invoke<number>("dap_connect", { port: adapterPort });
    childSessions.add(child);
    await requestOn(child, "initialize", {
      adapterID: typeof configuration.type === "string" ? configuration.type : "pwa-node",
      pathFormat: "path",
      linesStartAt1: true,
      columnsStartAt1: true,
      supportsVariableType: true,
    });
    const launch = requestOn(child, "launch", {
      ...configuration,
      request: configuration.request ?? args.request ?? "launch",
    }, 30_000).catch((error) => {
      host?.appendOutput(`Launch failed: ${error instanceof Error ? error.message : String(error)}\n`, "err");
      return null;
    });
    await waitForInitialized(child);
    await syncAllBreakpointsOn(child);
    await requestOn(child, "configurationDone", {}).catch(() => undefined);
    await launch;
    await respondToAdapterRequest(parent, message, true);
  } catch (error) {
    await respondToAdapterRequest(
      parent,
      message,
      false,
      undefined,
      error instanceof Error ? error.message : String(error),
    );
  }
}

async function handleAdapterRequest(session: number, message: DapMessage): Promise<void> {
  if (message.command === "startDebugging") {
    await handleStartDebugging(session, message);
  } else if (message.command === "runInTerminal") {
    await respondToAdapterRequest(session, message, false, undefined, "Talos does not run debuggee terminals through the adapter.");
  } else {
    // Unknown adapter-originated requests (e.g. custom): acknowledge
    // harmlessly instead of leaving the adapter blocked on a reply.
    await respondToAdapterRequest(session, message, true);
  }
}

async function handleMessage(session: number, message: DapMessage): Promise<void> {
  if (message.type === "response" && typeof message.request_seq === "number") {
    const key = `${session}:${message.request_seq}`;
    const entry = pending.get(key);
    if (!entry) return;
    pending.delete(key);
    window.clearTimeout(entry.timer);
    if (message.success) entry.resolve(message.body ?? null);
    else entry.reject(new Error(message.message || `${message.command ?? "request"} failed`));
    return;
  }
  if (message.type === "request" && message.command) {
    await handleAdapterRequest(session, message);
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
    case "initialized": {
      initializedSessions.add(session);
      initializedWaiters.get(session)?.();
      initializedWaiters.delete(session);
      break;
    }
    case "breakpoint": {
      const bp = (body.breakpoint ?? {}) as { id?: number; verified?: boolean; line?: number; source?: { path?: string } };
      if (typeof bp.verified !== "boolean") break;
      const known = typeof bp.id === "number" ? breakpointIds.get(bp.id) : undefined;
      const path = bp.source?.path ?? known?.path;
      const line = typeof bp.line === "number" ? bp.line : known?.line;
      if (path && typeof line === "number") host?.onBreakpointVerified(path, line, bp.verified);
      break;
    }
    case "stopped": {
      stoppedInfo = {
        session,
        threadId: typeof body.threadId === "number" ? body.threadId : 1,
        reason: typeof body.reason === "string" ? body.reason : "stopped",
      };
      setUiState("stopped");
      await showStoppedLocation();
      break;
    }
    case "exited":
      if (session === parentSession && childSessions.size > 0) break;
      exitCode = typeof body.exitCode === "number" ? body.exitCode : null;
      break;
    case "terminated":
      if (session === parentSession && childSessions.size > 0) {
        // Parent launcher terminating after handing off to a child
        // session is not the end of debugging.
        parentSession = null;
        break;
      }
      host?.appendOutput(`— program finished${exitCode !== null ? ` (exit ${exitCode})` : ""}\n`, "dim");
      host?.status("Debugger stopped.");
      void stopDebugSession();
      break;
    default:
      break;
  }
}

function requestOn(
  session: number,
  command: string,
  args?: Record<string, unknown>,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<unknown> {
  const seq = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pending.delete(`${session}:${seq}`);
      reject(new Error(`${command} timed out`));
    }, timeoutMs);
    pending.set(`${session}:${seq}`, { resolve, reject, timer });
    void invoke("dap_send", {
      session,
      message: { seq, type: "request", command, arguments: args ?? {} },
    }).catch((error) => {
      window.clearTimeout(timer);
      pending.delete(`${session}:${seq}`);
      reject(error instanceof Error ? error : new Error(String(error)));
    });
  });
}

function request(command: string, args?: Record<string, unknown>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<unknown> {
  const session = controlSession();
  if (session === null) return Promise.reject(new Error("No debug session."));
  return requestOn(session, command, args, timeoutMs);
}

interface DapFrame {
  id: number;
  name: string;
  source?: { path?: string };
  line?: number;
  column?: number;
}

function normalizeSourcePath(path: string): string {
  if (!path.startsWith("file://")) return path;
  try {
    return decodeURIComponent(new URL(path).pathname);
  } catch {
    return path.slice("file://".length);
  }
}

async function showStoppedLocation(): Promise<void> {
  if (!stoppedInfo || !host) return;
  const frames = (await request("stackTrace", { threadId: stoppedInfo.threadId, startFrame: 0, levels: 1 })
    .catch(() => null)) as { stackFrames?: DapFrame[] } | null;
  const frame = frames?.stackFrames?.[0];
  if (!frame || typeof frame.line !== "number") return;
  const rawPath = frame.source?.path ? normalizeSourcePath(frame.source.path) : "";
  const column = typeof frame.column === "number" ? frame.column : 1;
  // Internal frames (e.g. <node_internals>/...) have no editor location;
  // still show locals below, but don't navigate away to a fake path.
  if (rawPath && !rawPath.startsWith("<")) {
    host.appendOutput(`⏸ ${stoppedInfo.reason} at ${rawPath}:${frame.line}\n`, "dim");
    host.status(`Stopped at ${rawPath.split(/[\\/]/).pop() ?? rawPath}:${frame.line}`);
    await host.showLocation(rawPath, frame.line, column);
  }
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
    const value = typeof variable.value === "string"
      ? variable.value.replace(/\s+/g, " ").trim().slice(0, 120)
      : "";
    lines.push(`${indent}${variable.name}${type} = ${value}`);
    // Don't expand `this`/global or function values: js-debug returns
    // the whole global object there, which floods the console.
    const expandable = variable.name !== "this"
      && !value.startsWith("function")
      && !value.startsWith("f {");
    if (variable.variablesReference && depth < 2 && expandable) {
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
  const session = controlSession();
  if (!host || session === null) return;
  await syncBreakpointsOn(session, path);
}

async function syncBreakpointsOn(session: number, path: string): Promise<void> {
  if (!host) return;
  const lines = host.breakpointsByPath()[path] ?? [];
  try {
    const result = (await requestOn(session, "setBreakpoints", {
      source: { path },
      breakpoints: lines.map((line) => ({ line })),
      lines,
      sourceModified: false,
    })) as { breakpoints?: { id?: number; verified?: boolean; line?: number }[] } | null;
    const breakpoints = result?.breakpoints ?? [];
    lines.forEach((line, index) => {
      const bp = breakpoints[index];
      if (bp && typeof bp.id === "number") breakpointIds.set(bp.id, { path, line });
      host?.onBreakpointVerified(path, line, Boolean(bp?.verified));
    });
  } catch {
    // Breakpoints sync is best-effort; the run continues without them.
  }
}

async function syncAllBreakpointsOn(session: number): Promise<void> {
  if (!host) return;
  for (const path of Object.keys(host.breakpointsByPath())) {
    await syncBreakpointsOn(session, path);
  }
}

export interface StartDebugOptions {
  program: string;
  args?: string[];
  cwd?: string | null;
  /** Extra environment variables for the debuggee (launch config). */
  env?: Record<string, string>;
}

export interface StartNodeDebugOptions extends StartDebugOptions {
  runtimeArgs?: string[];
}

async function startAdapterSession(
  debugHost: DebugHost,
  adapter: "python" | "node",
  initializeArgs: Record<string, unknown>,
  launchArgs: Record<string, unknown>,
  preparingText: string,
): Promise<void> {
  host = debugHost;
  installListeners();
  if (parentSession !== null) await stopDebugSession();
  host.status(preparingText);
  setUiState("running");
  let info: DapStartInfo;
  try {
    info = await invoke<DapStartInfo>("dap_start", { root: launchArgs.cwd ?? null, adapter });
  } catch (error) {
    setUiState("none");
    host.appendOutput(`Could not start the debugger: ${String(error)}\n`, "err");
    host.status(`Debugger failed to start: ${String(error)}`);
    return;
  }
  parentSession = info.session;
  adapterPort = info.port;
  try {
    await requestOn(parentSession, "initialize", initializeArgs);
    const launch = requestOn(parentSession, "launch", launchArgs, 30_000).catch((error) => {
      host?.appendOutput(`Launch failed: ${error instanceof Error ? error.message : String(error)}\n`, "err");
      return null;
    });
    await waitForInitialized(parentSession);
    await syncAllBreakpointsOn(parentSession);
    await requestOn(parentSession, "configurationDone", {}).catch(() => undefined);
    await launch;
    host.appendOutput(`▶ debugging ${String(launchArgs.program ?? "")}\n`, "dim");
  } catch (error) {
    host.appendOutput(`Debugger setup failed: ${error instanceof Error ? error.message : String(error)}\n`, "err");
    await stopDebugSession();
  }
}

export async function startPythonDebug(
  debugHost: DebugHost,
  options: StartDebugOptions,
): Promise<void> {
  await startAdapterSession(
    debugHost,
    "python",
    {
      adapterID: "python",
      pathFormat: "path",
      linesStartAt1: true,
      columnsStartAt1: true,
      supportsVariableType: true,
    },
    {
      program: options.program,
      args: options.args ?? [],
      cwd: options.cwd ?? undefined,
      stopOnEntry: false,
      console: "internalConsole",
      justMyCode: true,
      ...(options.env && Object.keys(options.env).length ? { env: options.env } : {}),
    },
    "Preparing the Python debugger (one-time setup if needed)…",
  );
}

export async function startNodeDebug(
  debugHost: DebugHost,
  options: StartNodeDebugOptions,
): Promise<void> {
  await startAdapterSession(
    debugHost,
    "node",
    {
      adapterID: "pwa-node",
      pathFormat: "path",
      linesStartAt1: true,
      columnsStartAt1: true,
      supportsVariableType: true,
    },
    {
      type: "pwa-node",
      request: "launch",
      name: options.program.split(/[\\/]/).pop() ?? options.program,
      program: options.program,
      args: options.args ?? [],
      cwd: options.cwd ?? undefined,
      stopOnEntry: false,
      console: "internalConsole",
      skipFiles: ["<node_internals>/**"],
      ...(options.runtimeArgs?.length ? { runtimeArgs: options.runtimeArgs } : {}),
      ...(options.env && Object.keys(options.env).length ? { env: options.env } : {}),
    },
    "Preparing the Node.js debugger (one-time adapter download if needed)…",
  );
}

async function stepControl(command: string): Promise<void> {
  if (!stoppedInfo) return;
  const session = stoppedInfo.session;
  const threadId = stoppedInfo.threadId;
  stoppedInfo = null;
  setUiState("running");
  host?.showLocation("", 0, 0);
  try {
    await requestOn(session, command, { threadId });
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
  const sessions = [
    ...(parentSession !== null ? [parentSession] : []),
    ...childSessions,
  ];
  const control = controlSession();
  parentSession = null;
  childSessions.clear();
  adapterPort = null;
  stoppedInfo = null;
  initializedSessions.clear();
  initializedWaiters.clear();
  breakpointIds.clear();
  for (const entry of pending.values()) {
    window.clearTimeout(entry.timer);
    entry.reject(new Error("Debug session stopped."));
  }
  pending.clear();
  setUiState("none");
  host?.showLocation("", 0, 0);
  if (control !== null) {
    await invoke("dap_send", {
      session: control,
      message: { seq: ++sequence, type: "request", command: "disconnect", arguments: { terminateDebuggee: true } },
    }).catch(() => undefined);
  }
  for (const session of sessions) {
    await invoke("dap_stop", { session }).catch(() => undefined);
  }
}
