// Real Language Server Protocol client.
//
// The Rust side (`app/src-tauri/src/lsp.rs`) owns the server process and
// frames JSON-RPC over stdio. This module speaks the protocol: initialize,
// document synchronisation, diagnostics, completion, hover, go-to-definition,
// and formatting.
//
// It is deliberately honest. A server is only started when the language config
// names one and the executable is installed. When no server is available the
// status text says so, and Talos's local pattern checks remain the only
// diagnostics.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { StateEffect, StateField, Text } from "@codemirror/state";
import type { Extension, Range } from "@codemirror/state";
import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { Diagnostic } from "@codemirror/lint";
import { Decoration, EditorView, WidgetType, hoverTooltip, showTooltip, tooltips } from "@codemirror/view";
import type { DecorationSet, Tooltip } from "@codemirror/view";
import { signatureCallContext } from "./signature-context";

export const SEMANTIC_TOKEN_TYPES = [
  "namespace", "type", "class", "enum", "interface", "struct", "typeParameter",
  "parameter", "variable", "property", "enumMember", "event", "function",
  "method", "macro", "keyword", "modifier", "comment", "string", "number",
  "regexp", "operator", "decorator",
  ] as const;

export const SEMANTIC_TOKEN_MODIFIERS = [
  "declaration", "definition", "readonly", "static", "deprecated",
  "async", "documentation", "defaultLibrary",
] as const;

export interface LspPosition {
  line: number;
  character: number;
}

export interface LspRange {
  start: LspPosition;
  end: LspPosition;
}

export interface LspServerInfo {
  language_id: string;
  language_name: string;
  command: string;
  args: string[];
  available: boolean;
  env?: Array<[string, string]>;
  tsserver_path?: string | null;
}

export type LspStatusKind =
  | "idle"
  | "no-server"
  | "not-installed"
  | "starting"
  | "ready"
  | "error";

interface LspDiagnostic {
  range: LspRange;
  severity?: number;
  message: string;
  source?: string;
  code?: unknown;
}

interface LspCompletionItem {
  label: string;
  kind?: number;
  detail?: string;
  documentation?: unknown;
  insertText?: string;
  insertTextFormat?: number;
  textEdit?: {
    newText?: string;
    range?: LspRange;
    insert?: LspRange;
    replace?: LspRange;
  };
  sortText?: string;
}

interface LspMessage {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code?: number; message?: string };
}

interface PublishDiagnosticsParams {
  uri: string;
  diagnostics?: LspDiagnostic[];
}

interface ActiveDocument {
  uri: string;
  path: string;
  version: number;
  text: string;
}

interface ActiveSession {
  id: number;
  languageId: string;
  languageName: string;
  root: string | null;
  initialized: boolean;
  doc: ActiveDocument | null;
  capabilities: {
    completion: boolean;
    hover: boolean;
    definition: boolean;
    formatting: boolean;
    references: boolean;
    rename: boolean;
    workspaceSymbols: boolean;
    codeActions: boolean;
    semanticTokens: boolean;
    inlayHints: boolean;
    signatureHelp: boolean;
  };
  semanticLegend?: { tokenTypes: string[]; tokenModifiers: string[] };
  signatureTriggers?: string[];
}

type DefinitionHandler = (path: string, position: LspPosition) => void | Promise<void>;

const COMPLETION_KIND: Record<number, string> = {
  1: "text",
  2: "method",
  3: "function",
  4: "function",
  5: "property",
  6: "variable",
  7: "class",
  8: "interface",
  9: "namespace",
  10: "property",
  11: "constant",
  12: "constant",
  13: "enum",
  14: "keyword",
  15: "text",
  16: "constant",
  17: "text",
  18: "text",
  20: "constant",
  21: "constant",
  22: "class",
  23: "text",
  24: "keyword",
  25: "type",
};

const SEVERITY: Record<number, Diagnostic["severity"]> = {
  1: "error",
  2: "warning",
  3: "info",
  4: "hint",
};

let active: ActiveSession | null = null;
let starting: Promise<ActiveSession | null> | null = null;
let nextRequestId = 1;
let statusKind: LspStatusKind = "idle";
let statusDetail = "";

const pending = new Map<
  number,
  { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: number }
>();
const diagnosticsByUri = new Map<string, Diagnostic[]>();
// Server availability is cached briefly: installing a language server
// mid-session becomes visible within SERVER_CACHE_MS instead of never.
const SERVER_CACHE_MS = 30_000;
const serverCache = new Map<string, { info: LspServerInfo | null; checkedAt: number }>();
// One auto-install attempt per language per session: a failed install
// (offline, no npm/pip) must not retry on every file activation.
const installAttempted = new Set<string>();

async function tryInstallServer(server: LspServerInfo, path: string): Promise<boolean> {
  if (installAttempted.has(server.language_id)) return false;
  installAttempted.add(server.language_id);
  setStatus(
    "starting",
    `Installing the ${server.language_name} language server (one-time download)…`,
  );
  statusListener?.();
  try {
    await invoke("lsp_ensure_server", { languageId: server.language_id });
    serverCache.delete(path);
    return true;
  } catch {
    return false;
  }
}

let listenersInstalled: Promise<void> | null = null;
let statusListener: (() => void) | null = null;
let definitionHandler: DefinitionHandler | null = null;
let notifier: ((message: string) => void) | null = null;

// ---------- pure helpers ----------

export function offsetToLspPosition(doc: Text, offset: number): LspPosition {
  const clamped = Math.max(0, Math.min(offset, doc.length));
  const line = doc.lineAt(clamped);
  return { line: line.number - 1, character: clamped - line.from };
}

export function lspPositionToOffset(doc: Text, position: LspPosition): number {
  const requested = Number.isFinite(position?.line) ? Math.trunc(position.line) : 0;
  const lineNumber = Math.max(1, Math.min(requested + 1, doc.lines));
  const line = doc.line(lineNumber);
  const character = Number.isFinite(position?.character) ? Math.max(0, Math.trunc(position.character)) : 0;
  return Math.min(line.from + character, line.to);
}

export function lspSeverityToCm(severity: number | undefined): Diagnostic["severity"] {
  return SEVERITY[severity ?? 0] ?? "info";
}

export function lspDiagnosticsToCm(
  doc: Text,
  diagnostics: readonly LspDiagnostic[],
  fallbackSource: string,
): Diagnostic[] {
  return diagnostics
    .map((diagnostic) => {
      const from = lspPositionToOffset(doc, diagnostic.range.start);
      let to = lspPositionToOffset(doc, diagnostic.range.end);
      if (to < from) to = from;
      if (to === from && from < doc.length) to = from + 1;
      return {
        from,
        to,
        severity: lspSeverityToCm(diagnostic.severity),
        message: diagnostic.message || "Language server reported a problem.",
        source: diagnostic.source?.trim() || fallbackSource,
      };
    })
    .sort((left, right) => left.from - right.from || left.to - right.to);
}

/** Converts LSP hover contents (MarkupContent, MarkedString, or arrays). */
export function lspHoverText(contents: unknown): string {
  if (contents === null || contents === undefined) return "";
  if (typeof contents === "string") return contents;
  if (Array.isArray(contents)) {
    return contents
      .map((part) => lspHoverText(part))
      .filter((part) => part.trim().length > 0)
      .join("\n\n");
  }
  if (typeof contents === "object") {
    const value = (contents as { value?: unknown }).value;
    const language = (contents as { language?: unknown }).language;
    if (typeof value === "string") {
      return typeof language === "string" && language
        ? `\`\`\`${language}\n${value}\n\`\`\``
        : value;
    }
  }
  return "";
}

/** Strips LSP snippet placeholders so plain insertion never shows `${1:x}`. */
export function snippetToPlainText(text: string): string {
  return text
    .replace(/\$\{\d+:([^}]*)\}/g, "$1")
    .replace(/\$\{\d+\}/g, "")
    .replace(/\$(\d+)/g, "")
    .replace(/\\\$/g, "$");
}

export function lspCompletionOptions(items: readonly LspCompletionItem[]): Completion[] {
  return items.map((item) => {
    const edit = item.textEdit;
    const snippet = item.insertTextFormat === 2;
    const insert =
      edit?.newText ?? item.insertText ?? item.label;
    const plain = snippet ? snippetToPlainText(insert) : insert;
    const range = edit?.range ?? edit?.replace ?? edit?.insert;
    const option: Completion = {
      label: item.label,
      detail: item.detail,
      info: lspHoverText(item.documentation) || undefined,
      type: COMPLETION_KIND[item.kind ?? 0] ?? "text",
      sortText: item.sortText,
    };
    option.apply = (view: EditorView, _completion, from: number, to: number) => {
      let start = from;
      let end = to;
      if (range) {
        start = lspPositionToOffset(view.state.doc, range.start);
        end = lspPositionToOffset(view.state.doc, range.end);
      }
      view.dispatch({
        changes: { from: start, to: end, insert: plain },
        selection: { anchor: start + plain.length },
        userEvent: "input.complete",
      });
    };
    return option;
  });
}

/** True when the file URI points at a local file the workspace can open. */
export function uriToPath(uri: string): string | null {
  try {
    const url = new URL(uri);
    if (url.protocol !== "file:") return null;
    let pathname = decodeURIComponent(url.pathname);
    if (/^\/[A-Za-z]:\//.test(pathname)) pathname = pathname.slice(1);
    if (!pathname) return null;
    return pathname;
  } catch {
    return null;
  }
}

export function pathToUri(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const absolute = normalized.startsWith("/") ? normalized : `/${normalized}`;
  const encoded = absolute
    .split("/")
    .map((segment) => encodeURIComponent(segment).replace(/%3A/gi, ":"))
    .join("/");
  return `file://${encoded}`;
}

// ---------- status ----------

function setStatus(kind: LspStatusKind, detail: string): void {
  statusKind = kind;
  statusDetail = detail;
  statusListener?.();
}

export function lspStatusKind(): LspStatusKind {
  return statusKind;
}

/** Honest sentence describing the current language-server situation. */
export function lspStatusText(): string {
  return statusDetail;
}

export function setLspStatusListener(listener: (() => void) | null): void {
  statusListener = listener;
}

export function setLspDefinitionHandler(handler: DefinitionHandler | null): void {
  definitionHandler = handler;
}

export function setLspNotifier(notify: ((message: string) => void) | null): void {
  notifier = notify;
}

function notify(message: string): void {
  notifier?.(message);
}

// ---------- transport ----------

function send(session: ActiveSession, message: LspMessage): Promise<void> {
  return invoke("lsp_send", { session: session.id, message });
}

function notifyServer(session: ActiveSession, method: string, params: unknown): Promise<void> {
  return send(session, { jsonrpc: "2.0", method, params });
}

function request(
  session: ActiveSession,
  method: string,
  params: unknown,
  timeoutMs = 15000,
): Promise<unknown> {
  const id = nextRequestId++;
  return new Promise((resolve, reject) => {
    const timer = (typeof window !== "undefined" ? window.setTimeout : setTimeout)(() => {
      pending.delete(id);
      reject(new Error(`${method} timed out`));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    send(session, { jsonrpc: "2.0", id, method, params }).catch((error) => {
      window.clearTimeout(timer);
      pending.delete(id);
      reject(error instanceof Error ? error : new Error(String(error)));
    });
  });
}

function ensureListening(): Promise<void> {
  if (!listenersInstalled) {
    listenersInstalled = (async () => {
      await listen<{ session: number; message: LspMessage }>("talos://lsp-message", (event) => {
        handleMessage(event.payload.session, event.payload.message);
      });
      await listen<{ session: number; reason: string }>("talos://lsp-exit", (event) => {
        handleExit(event.payload.session, event.payload.reason);
      });
    })();
  }
  return listenersInstalled;
}

function handleMessage(sessionId: number, message: LspMessage): void {
  if (!active || active.id !== sessionId) return;

  if (message.id !== undefined && message.id !== null && message.method === undefined) {
    const entry = pending.get(Number(message.id));
    if (!entry) return;
    pending.delete(Number(message.id));
    window.clearTimeout(entry.timer);
    if (message.error) {
      entry.reject(new Error(message.error.message || "Language server error"));
    } else {
      entry.resolve(message.result);
    }
    return;
  }

  if (typeof message.method === "string") {
    if (message.id !== undefined && message.id !== null) {
      respondToServerRequest(active, message);
      return;
    }
    switch (message.method) {
      case "textDocument/publishDiagnostics":
        updateDiagnostics(message.params as PublishDiagnosticsParams);
        break;
      case "window/showMessage":
        handleShowMessage(message.params);
        break;
      default:
        break;
    }
  }
}

function respondToServerRequest(session: ActiveSession, message: LspMessage): void {
  let result: unknown = null;
  if (message.method === "workspace/configuration") {
    const items = (message.params as { items?: unknown[] } | undefined)?.items ?? [];
    result = items.map(() => null);
  } else if (message.method === "workspace/applyEdit") {
    result = {
      applied: false,
      failureReason:
        "Talos does not apply workspace edits from language servers; only explicit editor actions change files.",
    };
  }
  void send(session, { jsonrpc: "2.0", id: message.id, result }).catch(() => {});
}

function handleShowMessage(params: unknown): void {
  const message = (params as { message?: unknown } | undefined)?.message;
  if (typeof message === "string" && message.trim()) notify(message.trim());
}

function handleExit(sessionId: number, reason: string): void {
  if (!active || active.id !== sessionId) return;
  const name = active.languageName;
  active = null;
  for (const [id, entry] of pending) {
    window.clearTimeout(entry.timer);
    entry.reject(new Error("Language server stopped."));
    pending.delete(id);
  }
  diagnosticsByUri.clear();
  setStatus("error", `${name} language server stopped: ${reason}. Talos local checks remain active.`);
  statusListener?.();
}

function updateDiagnostics(params: PublishDiagnosticsParams): void {
  const session = active;
  if (!session?.doc || !params || params.uri !== session.doc.uri) return;
  const source = `${session.languageName} language server`;
  const doc = Text.of(session.doc.text.split("\n"));
  diagnosticsByUri.set(
    params.uri,
    lspDiagnosticsToCm(doc, params.diagnostics ?? [], source),
  );
  statusListener?.();
}

// ---------- lifecycle ----------

async function serverFor(path: string): Promise<LspServerInfo | null> {
  const cached = serverCache.get(path);
  if (cached && Date.now() - cached.checkedAt < SERVER_CACHE_MS) return cached.info;
  try {
    const info = await invoke<LspServerInfo | null>("lsp_server_for_path", { path });
    serverCache.set(path, { info: info ?? null, checkedAt: Date.now() });
    return info ?? null;
  } catch {
    serverCache.set(path, { info: null, checkedAt: Date.now() });
    return null;
  }
}

async function stopSession(): Promise<void> {
  const session = active;
  active = null;
  for (const [id, entry] of pending) {
    window.clearTimeout(entry.timer);
    entry.reject(new Error("Language server stopped."));
    pending.delete(id);
  }
  diagnosticsByUri.clear();
  if (!session) return;
  if (session.doc) {
    await notifyServer(session, "textDocument/didClose", {
      textDocument: { uri: session.doc.uri },
    }).catch(() => {});
  }
  await invoke("lsp_stop", { session: session.id }).catch(() => {});
}

async function ensureSession(
  server: LspServerInfo,
  root: string | null,
): Promise<ActiveSession | null> {
  if (active && active.languageId === server.language_id && active.root === root) {
    return active;
  }
  if (starting) {
    const started = await starting;
    if (started && started.languageId === server.language_id && started.root === root) {
      return started;
    }
  }
  await stopSession();
  starting = startSession(server, root);
  try {
    return await starting;
  } finally {
    starting = null;
  }
}

async function startSession(server: LspServerInfo, root: string | null): Promise<ActiveSession | null> {
  setStatus("starting", `${server.language_name} language server (${server.command}) starting…`);
  try {
    await ensureListening();
    const id = await invoke<number>("lsp_start", {
      languageId: server.language_id,
      root,
    });
    const session: ActiveSession = {
      id,
      languageId: server.language_id,
      languageName: server.language_name,
      root,
      initialized: false,
      doc: null,
      capabilities: {
        completion: false,
        hover: false,
        definition: false,
        formatting: false,
        references: false,
        rename: false,
        workspaceSymbols: false,
        codeActions: false,
        semanticTokens: false,
        inlayHints: false,
        signatureHelp: false,
      },
    };
    active = session;
    const result = (await request(
      session,
      "initialize",
      {
        processId: null,
        clientInfo: { name: "Talos Crest", version: "0.1.0" },
        rootUri: root ? pathToUri(root) : null,
        workspaceFolders: root ? [{ uri: pathToUri(root), name: root.split(/[\\/]/).pop() ?? root }] : null,
        capabilities: {
          workspace: { workspaceFolders: false, configuration: false, applyEdit: false },
          textDocument: {
            synchronization: { dynamicRegistration: false, didSave: false, willSave: false },
            completion: {
              dynamicRegistration: false,
              completionItem: {
                snippetSupport: false,
                documentationFormat: ["plaintext", "markdown"],
              },
            },
            hover: { dynamicRegistration: false, contentFormat: ["markdown", "plaintext"] },
            definition: { dynamicRegistration: false, linkSupport: true },
            references: { dynamicRegistration: false },
            rename: { dynamicRegistration: false, prepareSupport: false },
            formatting: { dynamicRegistration: false },
            semanticTokens: {
              dynamicRegistration: false,
              requests: { range: false, full: true, fullDelta: false },
              tokenTypes: [...SEMANTIC_TOKEN_TYPES],
              tokenModifiers: [...SEMANTIC_TOKEN_MODIFIERS],
              legend: {
                tokenTypes: [...SEMANTIC_TOKEN_TYPES],
                tokenModifiers: [...SEMANTIC_TOKEN_MODIFIERS],
              },
              formats: ["relative"],
            },
            inlayHint: { dynamicRegistration: false },
            signatureHelp: { dynamicRegistration: false },
            publishDiagnostics: { relatedInformation: false, versionSupport: false },
          },
          window: { workDoneProgress: false },
        },
        initializationOptions: server.tsserver_path
          ? { tsserver: { path: server.tsserver_path, fallbackPath: server.tsserver_path } }
          : {},
      },
      // JDT-LS cold start (workspace import) routinely exceeds the
      // default budget; other servers answer in well under a second.
      server.language_id === "java" ? 180_000 : 20_000,
    )) as { capabilities?: Record<string, unknown> } | null;

    const capabilities = result?.capabilities ?? {};
    session.capabilities = {
      completion: Boolean(capabilities.completionProvider),
      hover: Boolean(capabilities.hoverProvider),
      definition: Boolean(capabilities.definitionProvider),
      formatting: Boolean(capabilities.documentFormattingProvider),
      references: Boolean(capabilities.referencesProvider),
      rename: Boolean(capabilities.renameProvider),
      workspaceSymbols: Boolean(capabilities.workspaceSymbolProvider),
      codeActions: Boolean(capabilities.codeActionProvider),
      semanticTokens: Boolean(capabilities.semanticTokensProvider),
      inlayHints: Boolean(capabilities.inlayHintProvider),
      signatureHelp: Boolean(capabilities.signatureHelpProvider),
    };
    const sigProvider = capabilities.signatureHelpProvider as
      | { triggerCharacters?: unknown; retriggerCharacters?: unknown }
      | undefined;
    const triggers = [
      ...(Array.isArray(sigProvider?.triggerCharacters) ? sigProvider.triggerCharacters : []),
      ...(Array.isArray(sigProvider?.retriggerCharacters) ? sigProvider.retriggerCharacters : []),
    ].filter((t): t is string => typeof t === "string" && t.length === 1);
    session.signatureTriggers = triggers.length ? triggers : ["(", ","];
    const legend = (capabilities.semanticTokensProvider as {
      legend?: { tokenTypes?: unknown; tokenModifiers?: unknown };
    } | undefined)?.legend;
    if (Array.isArray(legend?.tokenTypes) && legend.tokenTypes.every((t) => typeof t === "string")) {
      session.semanticLegend = {
        tokenTypes: legend.tokenTypes as string[],
        tokenModifiers: Array.isArray(legend.tokenModifiers)
          ? (legend.tokenModifiers.filter((m) => typeof m === "string") as string[])
          : [],
      };
    }
    session.initialized = true;
    await notifyServer(session, "initialized", {});
    setStatus(
      "ready",
      `${server.language_name} language server (${server.command}) is connected. ` +
        intelligenceSummary(session.capabilities),
    );
    return session;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setStatus(
      "error",
      `${server.language_name} language server could not start: ${message}. Talos local checks remain active.`,
    );
    await stopSession();
    return null;
  }
}

function intelligenceSummary(capabilities: ActiveSession["capabilities"]): string {
  const parts: string[] = [];
  if (capabilities.completion) parts.push("completion");
  if (capabilities.hover) parts.push("hover");
  if (capabilities.definition) parts.push("go to definition");
  if (capabilities.references) parts.push("references");
  if (capabilities.rename) parts.push("rename");
  if (capabilities.signatureHelp) parts.push("signature help");
  if (capabilities.formatting) parts.push("formatting");
  if (!parts.length) return "This server did not advertise editor features Talos uses; diagnostics only.";
  return `Server-provided ${parts.join(", ")} are available, plus diagnostics.`;
}

/** Re-points language intelligence at the active document. */
export async function lspActivate(
  path: string | null,
  text: string,
  root: string | null,
): Promise<void> {
  if (!path) {
    const session = active;
    const document = session?.doc ?? null;
    if (session && document) {
      session.doc = null;
      diagnosticsByUri.delete(document.uri);
      await notifyServer(session, "textDocument/didClose", {
        textDocument: { uri: document.uri },
      }).catch(() => {});
    }
    if (!session) {
      setStatus("idle", "");
    } else {
      setStatus(
        "no-server",
        "No file is open. Talos local pattern checks remain available for supported languages.",
      );
    }
    statusListener?.();
    return;
  }

  const server = await serverFor(path);
  if (!server) {
    setStatus(
      "no-server",
      "No language server is configured for this file. Talos local pattern checks remain active.",
    );
    await stopSession();
    return;
  }
  if (!server.available) {
    if (await tryInstallServer(server, path)) {
      return lspActivate(path, text, root);
    }
    setStatus(
      "not-installed",
      `${server.language_name} language server '${server.command}' is not installed on this machine, ` +
        "so Talos local pattern checks remain the only diagnostics.",
    );
    await stopSession();
    return;
  }

  const session = await ensureSession(server, root);
  if (!session) return;
  await openDocument(session, server, path, text);
}

async function openDocument(
  session: ActiveSession,
  server: LspServerInfo,
  path: string,
  text: string,
): Promise<void> {
  const uri = pathToUri(path);
  if (session.doc && session.doc.uri === uri) {
    if (session.doc.text !== text) {
      session.doc.version += 1;
      session.doc.text = text;
      diagnosticsByUri.delete(uri);
      await notifyServer(session, "textDocument/didChange", {
        textDocument: { uri, version: session.doc.version },
        contentChanges: [{ text }],
      }).catch(() => {});
      statusListener?.();
    }
    return;
  }
  if (session.doc) {
    const previous = session.doc.uri;
    session.doc = null;
    await notifyServer(session, "textDocument/didClose", {
      textDocument: { uri: previous },
    }).catch(() => {});
    diagnosticsByUri.delete(previous);
  }
  session.doc = { uri, path, version: 1, text };
  await notifyServer(session, "textDocument/didOpen", {
    textDocument: { uri, languageId: server.language_id, version: 1, text },
  }).catch((error) => {
    setStatus("error", `Could not open the document in ${server.language_name} language server: ${String(error)}`);
  });
}

export function lspIsActive(): boolean {
  return Boolean(active?.initialized && active.doc);
}

/** Sends the latest full document text to the active server. */
export function lspDocumentChanged(text: string): void {
  const session = active;
  const document = session?.doc;
  if (!session?.initialized || !document || document.text === text) return;
  document.version += 1;
  document.text = text;
  // Diagnostics computed against the previous text must not be painted at
  // stale offsets. They return with the next server notification.
  diagnosticsByUri.delete(document.uri);
  statusListener?.();
  void notifyServer(session, "textDocument/didChange", {
    textDocument: { uri: document.uri, version: document.version },
    contentChanges: [{ text }],
  }).catch(() => {});
}

export function lspDiagnosticsForActive(): readonly Diagnostic[] {
  const uri = active?.doc?.uri;
  return uri ? diagnosticsByUri.get(uri) ?? [] : [];
}

export async function lspShutdown(): Promise<void> {
  await stopSession();
}

// ---------- editor features ----------

export async function lspComplete(context: CompletionContext): Promise<CompletionResult | null> {
  const session = active;
  if (!session?.initialized || !session.doc || !session.capabilities.completion) return null;
  const word = context.matchBefore(/[\w$#@!-]*/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  const doc = context.state.doc;
  try {
    const result = await request(
      session,
      "textDocument/completion",
      {
        textDocument: { uri: session.doc.uri },
        position: offsetToLspPosition(doc, context.pos),
        context: { triggerKind: context.explicit ? 1 : 2 },
      },
      8000,
    );
    if (active !== session) return null;
    const items = Array.isArray(result)
      ? (result as LspCompletionItem[])
      : ((result as { items?: LspCompletionItem[] } | null)?.items ?? []);
    if (!items.length) return null;
    return {
      from: word.from,
      options: lspCompletionOptions(items),
      validFor: /^[\w$#@!-]*$/,
    };
  } catch {
    return null;
  }
}

export function lspHoverExtension(): Extension {
  return hoverTooltip(
    async (view, pos) => {
      const session = active;
      if (!session?.initialized || !session.doc || !session.capabilities.hover) return null;
      try {
        const result = (await request(
          session,
          "textDocument/hover",
          {
            textDocument: { uri: session.doc.uri },
            position: offsetToLspPosition(view.state.doc, pos),
          },
          5000,
        )) as { contents?: unknown; range?: LspRange } | null;
        if (active !== session) return null;
        const text = lspHoverText(result?.contents);
        if (!text.trim()) return null;
        const doc = view.state.doc;
        const range = result?.range;
        const from = range ? lspPositionToOffset(doc, range.start) : pos;
        const end = range ? lspPositionToOffset(doc, range.end) : pos;
        return {
          pos: from,
          end: end > from ? end : undefined,
          create: () => {
            const dom = document.createElement("div");
            dom.className = "cm-tooltip-lsp";
            renderHover(dom, text);
            return { dom };
          },
        };
      } catch {
        return null;
      }
    },
    { hoverTime: 350 },
  );
}

function renderHover(dom: HTMLElement, text: string): void {
  for (const block of text.split(/```/)) {
    const value = block.trim();
    if (!value) continue;
    const pieces = value.split("\n");
    const fence = pieces[0];
    if (pieces.length > 1 && /^[a-zA-Z0-9_+-]*$/.test(fence)) {
      const pre = document.createElement("pre");
      pre.textContent = pieces.slice(1).join("\n");
      dom.appendChild(pre);
      continue;
    }
    const paragraph = document.createElement("p");
    const parts = value.split(/(`[^`]+`)/g);
    for (const part of parts) {
      if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
        const code = document.createElement("code");
        code.textContent = part.slice(1, -1);
        paragraph.appendChild(code);
      } else if (part) {
        paragraph.appendChild(document.createTextNode(part));
      }
    }
    dom.appendChild(paragraph);
  }
}

export async function lspGoToDefinition(view: EditorView): Promise<boolean> {
  const session = active;
  if (!session?.initialized || !session.doc || !session.capabilities.definition) {
    notify("No language server definition provider is active for this file.");
    return false;
  }
  try {
    const result = await request(session, "textDocument/definition", {
      textDocument: { uri: session.doc.uri },
      position: offsetToLspPosition(view.state.doc, view.state.selection.main.head),
    });
    if (active !== session) return false;
    const target = firstLocation(result);
    if (!target) {
      notify("The language server did not find a definition at the cursor.");
      return false;
    }
    const path = uriToPath(target.uri);
    if (!path) {
      notify("The language server returned a definition outside the local filesystem.");
      return false;
    }
    await definitionHandler?.(path, target.range.start);
    return true;
  } catch (error) {
    notify(`Go to definition failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

function firstLocation(result: unknown): { uri: string; range: LspRange } | null {
  const candidates = Array.isArray(result) ? result : result ? [result] : [];
  for (const candidate of candidates) {
    const value = candidate as {
      uri?: unknown;
      range?: LspRange;
      targetUri?: unknown;
      targetSelectionRange?: LspRange;
      targetRange?: LspRange;
    };
    if (typeof value.uri === "string" && value.range) {
      return { uri: value.uri, range: value.range };
    }
    if (typeof value.targetUri === "string") {
      return {
        uri: value.targetUri,
        range: value.targetSelectionRange ?? value.targetRange ?? { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
      };
    }
  }
  return null;
}

export async function lspFormatDocument(view: EditorView): Promise<boolean> {
  const session = active;
  if (!session?.initialized || !session.doc || !session.capabilities.formatting) {
    notify("No language server formatting provider is active for this file.");
    return false;
  }
  try {
    const result = await request(session, "textDocument/formatting", {
      textDocument: { uri: session.doc.uri },
      options: { tabSize: 4, insertSpaces: true },
    });
    if (active !== session) return false;
    const edits = Array.isArray(result)
      ? (result as { range: LspRange; newText: string }[])
      : [];
    if (!edits.length) {
      notify("The language server made no formatting changes.");
      return false;
    }
    const doc = view.state.doc;
    const changes = edits
      .map((edit) => ({
        from: lspPositionToOffset(doc, edit.range.start),
        to: lspPositionToOffset(doc, edit.range.end),
        insert: edit.newText,
      }))
      .sort((left, right) => right.from - left.from);
    view.dispatch({ changes });
    return true;
  } catch (error) {
    notify(`Format document failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

export interface LspLocation {
  path: string;
  range: LspRange;
}

function normalizeLocations(result: unknown): LspLocation[] {
  const candidates = Array.isArray(result) ? result : result ? [result] : [];
  const out: LspLocation[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const value = candidate as {
      uri?: unknown;
      range?: LspRange;
      targetUri?: unknown;
      targetSelectionRange?: LspRange;
      targetRange?: LspRange;
    };
    const uri = typeof value.uri === "string" ? value.uri : typeof value.targetUri === "string" ? value.targetUri : null;
    const range = value.range ?? value.targetSelectionRange ?? value.targetRange;
    if (!uri || !range) continue;
    const path = uriToPath(uri);
    if (!path) continue;
    const key = `${path}:${range.start.line}:${range.start.character}:${range.end.line}:${range.end.character}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ path, range });
  }
  return out;
}

export async function lspFindReferences(view: EditorView): Promise<LspLocation[]> {
  const session = active;
  if (!session?.initialized || !session.doc || !session.capabilities.references) {
    notify("No language server references provider is active for this file.");
    return [];
  }
  try {
    const result = await request(session, "textDocument/references", {
      textDocument: { uri: session.doc.uri },
      position: offsetToLspPosition(view.state.doc, view.state.selection.main.head),
      context: { includeDeclaration: true },
    });
    if (active !== session) return [];
    const locations = normalizeLocations(result);
    if (!locations.length) notify("The language server did not find references at the cursor.");
    return locations;
  } catch (error) {
    notify(`Find references failed: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

export interface LspWorkspaceSymbol {
  name: string;
  kind: string;
  path: string;
  range: LspRange;
}

const LSP_SYMBOL_KIND_NAMES: Record<number, string> = {
  1: "File", 2: "Module", 3: "Namespace", 4: "Package", 5: "Class", 6: "Method",
  7: "Property", 8: "Field", 9: "Constructor", 10: "Enum", 11: "Interface",
  12: "Function", 13: "Variable", 14: "Constant", 15: "String", 16: "Number",
  17: "Boolean", 18: "Array", 19: "Object", 20: "Key", 21: "Null",
  22: "EnumMember", 23: "Struct", 24: "Event", 25: "Operator", 26: "TypeParameter",
};

export function lspWorkspaceSymbolsAvailable(): boolean {
  return Boolean(active?.initialized && active.capabilities.workspaceSymbols);
}

/** Whole-workspace symbol search (`workspace/symbol`), normalized for the picker. */
export async function lspWorkspaceSymbols(query: string): Promise<LspWorkspaceSymbol[]> {
  const session = active;
  if (!session?.initialized || !session.capabilities.workspaceSymbols) return [];
  try {
    const result = await request(session, "workspace/symbol", { query });
    if (active !== session) return [];
    const candidates = Array.isArray(result) ? result : [];
    const out: LspWorkspaceSymbol[] = [];
    const seen = new Set<string>();
    for (const candidate of candidates) {
      const value = candidate as {
        name?: unknown;
        kind?: unknown;
        location?: { uri?: unknown; range?: LspRange };
        uri?: unknown;
        range?: LspRange;
      };
      const uri = typeof value.location?.uri === "string" ? value.location.uri
        : typeof value.uri === "string" ? value.uri : null;
      const range = value.location?.range ?? value.range;
      const name = typeof value.name === "string" && value.name ? value.name : "(unnamed)";
      if (!uri || !range) continue;
      const path = uriToPath(uri);
      if (!path) continue;
      const key = `${path}:${range.start.line}:${range.start.character}:${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        name,
        kind: typeof value.kind === "number" ? LSP_SYMBOL_KIND_NAMES[value.kind] ?? "Symbol" : "Symbol",
        path,
        range,
      });
      if (out.length >= MAX_WORKSPACE_SYMBOL_RESULTS) break;
    }
    return out;
  } catch {
    return [];
  }
}

const MAX_WORKSPACE_SYMBOL_RESULTS = 200;

export interface LspCodeAction {
  title: string;
  kind: string;
  edit?: { path: string; edits: { range: LspRange; newText: string }[] }[];
  command?: { title: string; command: string; arguments?: unknown[] };
}

/** Normalizes a WorkspaceEdit (changes map or documentChanges) to per-file edit lists. */
export function normalizeWorkspaceEdit(
  value: unknown,
): { path: string; edits: { range: LspRange; newText: string }[] }[] {
  if (!value || typeof value !== "object") return [];
  const grouped = new Map<string, { range: LspRange; newText: string }[]>();
  const push = (uri: unknown, edits: unknown) => {
    if (typeof uri !== "string" || !Array.isArray(edits)) return;
    const path = uriToPath(uri);
    if (!path) return;
    for (const entry of edits) {
      const edit = entry as { range?: LspRange; newText?: unknown };
      if (!edit.range || typeof edit.newText !== "string") continue;
      const list = grouped.get(path) ?? grouped.set(path, []).get(path)!;
      list.push({ range: edit.range, newText: edit.newText });
    }
  };
  const record = value as {
    changes?: Record<string, unknown>;
    documentChanges?: Array<{ textDocument?: { uri?: unknown }; edits?: unknown }>;
  };
  if (record.changes && typeof record.changes === "object") {
    for (const [uri, edits] of Object.entries(record.changes)) push(uri, edits);
  }
  if (Array.isArray(record.documentChanges)) {
    for (const change of record.documentChanges) push(change.textDocument?.uri, change.edits);
  }
  return [...grouped.entries()].map(([path, edits]) => ({ path, edits }));
}

export function lspCodeActionsAvailable(): boolean {
  return Boolean(active?.initialized && active.capabilities.codeActions);
}

/** Quick fixes and refactorings at the current selection (`textDocument/codeAction`). */
export async function lspCodeActions(view: EditorView): Promise<LspCodeAction[]> {
  const session = active;
  if (!session?.initialized || !session.doc || !session.capabilities.codeActions) return [];
  try {
    const doc = view.state.doc;
    const head = view.state.selection.main.head;
    const anchor = view.state.selection.main.anchor;
    const range = {
      start: offsetToLspPosition(doc, Math.min(anchor, head)),
      end: offsetToLspPosition(doc, Math.max(anchor, head)),
    };
    const severityNumber: Record<string, number> = { error: 1, warning: 2, info: 3, hint: 4 };
    const diagnostics = (diagnosticsByUri.get(session.doc.uri) ?? []).slice(0, 100).map((d) => ({
      range: {
        start: offsetToLspPosition(doc, Math.min(d.from, doc.length)),
        end: offsetToLspPosition(doc, Math.min(d.to, doc.length)),
      },
      severity: severityNumber[d.severity] ?? 2,
      message: d.message,
      ...(d.source ? { source: d.source } : {}),
    }));
    const baseParams = {
      textDocument: { uri: session.doc.uri },
      range,
      context: { diagnostics },
    };
    // Source actions (organize imports, fix all) are only returned when
    // explicitly requested via context.only — merge both responses.
    const [result, sourceResult] = await Promise.all([
      request(session, "textDocument/codeAction", baseParams),
      request(session, "textDocument/codeAction", {
        ...baseParams,
        context: { diagnostics, only: ["source"] },
      }).catch(() => null),
    ]);
    if (active !== session) return [];
    const merged: unknown[] = [
      ...(Array.isArray(result) ? result : []),
      ...(Array.isArray(sourceResult) ? sourceResult : []),
    ];
    const actions: LspCodeAction[] = [];
    const seenActions = new Set<string>();
    for (const item of merged) {
      const value = item as {
        title?: unknown;
        kind?: unknown;
        edit?: unknown;
        command?: { title?: unknown; command?: unknown; arguments?: unknown };
      };
      const title = typeof value.title === "string" && value.title ? value.title : null;
      if (!title) continue;
      const action: LspCodeAction = {
        title,
        kind: typeof value.kind === "string" ? value.kind : "",
      };
      const edit = normalizeWorkspaceEdit(value.edit);
      if (edit.length) action.edit = edit;
      const command = value.command;
      if (command && typeof command === "object" && typeof command.command === "string") {
        action.command = {
          title: typeof command.title === "string" && command.title ? command.title : title,
          command: command.command,
          arguments: Array.isArray(command.arguments) ? command.arguments : [],
        };
      }
      if (action.edit || action.command) {
        const key = `${action.title}|${action.kind}|${action.command?.command ?? ""}`;
        if (seenActions.has(key)) continue;
        seenActions.add(key);
        actions.push(action);
      }
      if (actions.length >= 100) break;
    }
    return actions;
  } catch {
    return [];
  }
}

/** Executes a server command and returns its result (often a WorkspaceEdit). */
export async function lspExecuteCommand(command: string, args?: unknown[]): Promise<unknown> {
  const session = active;
  if (!session?.initialized) return null;
  return request(session, "workspace/executeCommand", { command, arguments: args ?? [] });
}

export interface SemanticTokenSpan {
  line: number;
  startChar: number;
  length: number;
  typeIndex: number;
  modifiers: number;
}

/** Decodes a `semanticTokens/full` data array (relative quintuples). */
export function decodeSemanticTokens(data: ArrayLike<number>): SemanticTokenSpan[] {
  const tokens: SemanticTokenSpan[] = [];
  let line = 0;
  let character = 0;
  for (let i = 0; i + 4 < data.length; i += 5) {
    const deltaLine = data[i] | 0;
    const startDelta = data[i + 1] | 0;
    const length = data[i + 2] | 0;
    const typeIndex = data[i + 3] | 0;
    const modifiers = data[i + 4] | 0;
    line += deltaLine;
    character = deltaLine === 0 ? character + startDelta : startDelta;
    if (length > 0) tokens.push({ line, startChar: character, length, typeIndex, modifiers });
  }
  return tokens;
}

const setSemanticTokensEffect = StateEffect.define<{
  spans: SemanticTokenSpan[];
  types: readonly string[];
}>();

const semanticTokenField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    let next = value.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setSemanticTokensEffect)) continue;
      const { spans, types } = effect.value;
      const ranges: Range<Decoration>[] = [];
      const doc = tr.state.doc;
      const cap = Math.min(spans.length, 2000);
      for (let i = 0; i < cap; i++) {
        const span = spans[i];
        const lineNo = span.line + 1;
        if (lineNo < 1 || lineNo > doc.lines) continue;
        const type = types[span.typeIndex];
        if (!type) continue;
        const lineObj = doc.line(lineNo);
        const from = lineObj.from + Math.min(span.startChar, lineObj.length);
        const to = Math.min(lineObj.to, from + span.length);
        if (to <= from) continue;
        ranges.push(Decoration.mark({ class: `talos-sem talos-sem-${type}` }).range(from, to));
      }
      next = Decoration.set(ranges);
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

class InlayHintWidget extends WidgetType {
  constructor(private readonly text: string) {
    super();
  }
  eq(other: InlayHintWidget): boolean {
    return other.text === this.text;
  }
  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "talos-inlay-hint";
    span.textContent = this.text;
    return span;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

const setInlayHintsEffect = StateEffect.define<{ offset: number; text: string }[]>();

const inlayHintField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    let next = value.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setInlayHintsEffect)) continue;
      const ranges = effect.value
        .filter((hint) => hint.offset >= 0 && hint.offset <= tr.state.doc.length)
        .sort((a, b) => a.offset - b.offset)
        .map((hint) =>
          Decoration.widget({ widget: new InlayHintWidget(hint.text), side: 1 }).range(hint.offset, hint.offset),
        );
      next = Decoration.set(ranges);
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export const semanticTokensExtension: Extension = [semanticTokenField];
export const inlayHintsExtension: Extension = [inlayHintField];

let semanticTimer = 0;
let inlayTimer = 0;

export function scheduleSemanticTokens(view: EditorView): void {
  window.clearTimeout(semanticTimer);
  semanticTimer = window.setTimeout(() => void refreshSemanticTokens(view), 500);
}

export function scheduleInlayHints(view: EditorView): void {
  window.clearTimeout(inlayTimer);
  inlayTimer = window.setTimeout(() => void refreshInlayHints(view), 600);
}

async function refreshSemanticTokens(view: EditorView): Promise<void> {
  const session = active;
  if (!session?.initialized || !session.doc || !session.capabilities.semanticTokens) {
    view.dispatch({ effects: setSemanticTokensEffect.of({ spans: [], types: [] }) });
    return;
  }
  const uri = session.doc.uri;
  try {
    const result = (await request(session, "textDocument/semanticTokens/full", {
      textDocument: { uri },
    })) as { data?: number[] } | null;
    if (active !== session || !result) return;
    const spans = decodeSemanticTokens(result.data ?? []);
    const types = session.semanticLegend?.tokenTypes ?? [...SEMANTIC_TOKEN_TYPES];
    view.dispatch({ effects: setSemanticTokensEffect.of({ spans, types }) });
  } catch {
    // Semantic highlighting is progressive enhancement; syntax colors remain.
  }
}

async function refreshInlayHints(view: EditorView): Promise<void> {
  const session = active;
  const doc = view.state.doc;
  if (!session?.initialized || !session.doc || !session.capabilities.inlayHints) {
    view.dispatch({ effects: setInlayHintsEffect.of([]) });
    return;
  }
  const uri = session.doc.uri;
  try {
    const result = (await request(session, "textDocument/inlayHint", {
      textDocument: { uri },
      range: {
        start: { line: 0, character: 0 },
        end: { line: doc.lines - 1, character: doc.line(doc.lines).length },
      },
    }, 10000)) as Array<{ position?: LspPosition; label?: unknown }> | null;
    if (active !== session || !Array.isArray(result)) return;
    const hints: { offset: number; text: string }[] = [];
    for (const hint of result) {
      if (!hint.position) continue;
      const text = typeof hint.label === "string"
        ? hint.label
        : Array.isArray(hint.label)
          ? hint.label.map((part) => (part as { value?: unknown })?.value ?? "").join("")
          : "";
      if (!text.trim()) continue;
      hints.push({ offset: lspPositionToOffset(doc, hint.position), text });
      if (hints.length >= 200) break;
    }
    view.dispatch({ effects: setInlayHintsEffect.of(hints) });
  } catch {
    // Inlay hints are progressive enhancement.
  }
}

const setSignatureTooltipEffect = StateEffect.define<Tooltip | null>();

const signatureTooltipField = StateField.define<Tooltip | null>({
  create: () => null,
  update(value, tr) {
    // Replacement is driven by refreshSignatureHelp (which clears when
    // the cursor leaves the call); clearing here on every keystroke
    // would just flicker between keypress and the debounced reply.
    for (const effect of tr.effects) {
      if (effect.is(setSignatureTooltipEffect)) return effect.value;
    }
    return value;
  },
  provide: (field) => showTooltip.from(field),
});

export const signatureHelpExtension: Extension = [tooltips(), signatureTooltipField];

interface SignatureParameter {
  label?: string | [number, number];
  documentation?: unknown;
}

interface SignatureInfo {
  label: string;
  parameters?: SignatureParameter[];
  documentation?: unknown;
}

function signatureDocText(doc: Text, endPos: number): { insideCall: boolean; openPos: number } {
  const start = Math.max(0, endPos - 2000);
  const windowText = doc.sliceString(start, endPos);
  const context = signatureCallContext(windowText, windowText.length);
  return { insideCall: context.insideCall, openPos: start + context.openPos };
}

function renderSignatureDom(
  signature: SignatureInfo,
  activeParameter: number,
  signatureIndex: number,
  signatureCount: number,
): HTMLElement {
  const dom = document.createElement("div");
  dom.className = "talos-signature-tooltip";
  const header = document.createElement("div");
  header.className = "talos-sig-header";
  if (signatureCount > 1) {
    const count = document.createElement("span");
    count.className = "talos-sig-count";
    count.textContent = `${signatureIndex + 1}/${signatureCount}`;
    header.appendChild(count);
  }
  const labelEl = document.createElement("span");
  labelEl.className = "talos-sig-label";
  const params = signature.parameters ?? [];
  const spans: Array<[number, number]> = [];
  let searchFrom = 0;
  params.forEach((param, index) => {
    if (Array.isArray(param.label)) {
      spans[index] = param.label;
    } else if (typeof param.label === "string" && param.label) {
      const at = signature.label.indexOf(param.label, searchFrom);
      if (at >= 0) {
        spans[index] = [at, at + param.label.length];
        searchFrom = at + param.label.length;
      }
    }
  });
  let cursor = 0;
  params.forEach((_param, index) => {
    const span = spans[index];
    if (!span) return;
    const [from, to] = span;
    if (!(from >= cursor && to > from && to <= signature.label.length)) return;
    if (from > cursor) labelEl.appendChild(document.createTextNode(signature.label.slice(cursor, from)));
    const highlighted = document.createElement("span");
    highlighted.className = index === activeParameter ? "talos-sig-active" : "talos-sig-param";
    highlighted.textContent = signature.label.slice(from, to);
    labelEl.appendChild(highlighted);
    cursor = to;
  });
  labelEl.appendChild(document.createTextNode(signature.label.slice(cursor)));
  header.appendChild(labelEl);
  dom.appendChild(header);

  const activeParam = params[activeParameter];
  const docParts: string[] = [];
  const pushDoc = (value: unknown) => {
    if (typeof value === "string" && value.trim()) docParts.push(value.trim());
    else if (value && typeof value === "object") {
      const text = (value as { value?: unknown }).value;
      if (typeof text === "string" && text.trim()) docParts.push(text.trim());
    }
  };
  pushDoc(activeParam?.documentation);
  if (docParts[0] !== (typeof signature.documentation === "string" ? signature.documentation.trim() : "")) {
    pushDoc(signature.documentation);
  }
  if (docParts.length) {
    const docEl = document.createElement("div");
    docEl.className = "talos-sig-doc";
    docEl.textContent = docParts.join("\n\n").slice(0, 600);
    dom.appendChild(docEl);
  }
  return dom;
}

let signatureTimer = 0;
let lastSignatureKey = "";

export function scheduleSignatureHelp(view: EditorView): void {
  window.clearTimeout(signatureTimer);
  signatureTimer = window.setTimeout(() => void refreshSignatureHelp(view), 180);
}

async function refreshSignatureHelp(view: EditorView): Promise<void> {
  const session = active;
  const doc = view.state.doc;
  const head = view.state.selection.main.head;
  const clear = () => {
    lastSignatureKey = "";
    try {
      view.dispatch({ effects: setSignatureTooltipEffect.of(null) });
    } catch {
      // View may already be destroyed (tab closed mid-request).
    }
  };
  if (!session?.initialized || !session.doc || !session.capabilities.signatureHelp) {
    clear();
    return;
  }
  const { insideCall, openPos } = signatureDocText(doc, head);
  if (!insideCall) {
    clear();
    return;
  }
  const key = `${session.doc.uri}:${session.doc.version}:${head}`;
  if (key === lastSignatureKey) return;
  lastSignatureKey = key;
  try {
    const result = (await request(session, "textDocument/signatureHelp", {
      textDocument: { uri: session.doc.uri },
      position: offsetToLspPosition(doc, head),
      context: { triggerKind: 1, isRetrigger: true },
    }, 8000)) as {
      signatures?: SignatureInfo[];
      activeSignature?: number;
      activeParameter?: number;
    } | null;
    if (active !== session || !result?.signatures?.length) {
      clear();
      return;
    }
    const activeSignature = Math.max(0, Math.min(result.signatures.length - 1, result.activeSignature ?? 0));
    const signature = result.signatures[activeSignature];
    const activeParameter = Math.max(0, result.activeParameter ?? 0);
    const tooltip: Tooltip = {
      pos: openPos,
      above: false,
      create: () => ({
        dom: renderSignatureDom(signature, activeParameter, activeSignature, result.signatures!.length),
      }),
    };
    try {
      view.dispatch({ effects: setSignatureTooltipEffect.of(tooltip) });
    } catch {
      lastSignatureKey = "";
    }
  } catch {
    clear();
  }
}

export async function lspRenameSymbol(
  view: EditorView,
  newName: string,
): Promise<{ path: string; edits: { range: LspRange; newText: string }[] }[] | null> {
  const session = active;
  if (!session?.initialized || !session.doc || !session.capabilities.rename) {
    notify("No language server rename provider is active for this file.");
    return null;
  }
  try {
    const result = (await request(session, "textDocument/rename", {
      textDocument: { uri: session.doc.uri },
      position: offsetToLspPosition(view.state.doc, view.state.selection.main.head),
      newName,
    })) as { changes?: Record<string, { range: LspRange; newText: string }[]>; documentChanges?: unknown[] } | null;
    if (active !== session) return null;
    const grouped = new Map<string, { range: LspRange; newText: string }[]>();
    if (result?.changes && typeof result.changes === "object") {
      for (const [uri, edits] of Object.entries(result.changes)) {
        const path = uriToPath(uri);
        if (!path || !Array.isArray(edits)) continue;
        grouped.set(path, [...(grouped.get(path) ?? []), ...edits]);
      }
    }
    // Some servers return documentChanges (text edits). Handle the simple form.
    if (grouped.size === 0 && Array.isArray(result?.documentChanges)) {
      for (const change of result.documentChanges) {
        const item = change as { textDocument?: { uri?: string }; edits?: { range: LspRange; newText: string }[] };
        const path = typeof item.textDocument?.uri === "string" ? uriToPath(item.textDocument.uri) : null;
        if (!path || !Array.isArray(item.edits)) continue;
        grouped.set(path, [...(grouped.get(path) ?? []), ...item.edits]);
      }
    }
    if (grouped.size === 0) {
      notify("The language server did not return rename edits for this symbol.");
      return null;
    }
    return [...grouped.entries()].map(([path, edits]) => ({ path, edits }));
  } catch (error) {
    notify(`Rename symbol failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}
