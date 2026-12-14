import "./ui/design-system.css";
import {
  clampPanelSize,
  clampSidePaneSize,
  layoutModeLabel,
  nextLayoutPreference,
  parseLayoutPreference,
  resolveLayoutMode,
  type LayoutAxis,
  type LayoutMode,
  type LayoutPreference,
} from "./layout";
import { EditorView } from "codemirror";
import { Compartment, EditorState, Prec, RangeSet, StateEffect, StateField, Text } from "@codemirror/state";
import {
  defaultKeymap,
  history,
  historyKeymap,
  redo,
  redoDepth,
  toggleComment,
  undo,
  undoDepth,
} from "@codemirror/commands";
import {
  Decoration,
  GutterMarker,
  type DecorationSet,
  crosshairCursor,
  drawSelection,
  dropCursor,
  gutter,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  completionStatus,
  snippetCompletion,
  startCompletion,
} from "@codemirror/autocomplete";
import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { parseCompilerDiagnostics, type ParsedDiagnostic } from "./run-diagnostics";
import { markdownPreviewDocument } from "./md-render";
import { abbreviationBeforeCursor, expandAbbreviation } from "./emmet";
import {
  computeDelta,
  formatDeltaEvidence,
  hashText,
  makeBaseline,
  summarizeDelta,
  type DiagnosticSnapshotRow,
  type VerificationBaseline,
} from "./change-verification";
import { initSqlWorkbench, openSqlWorkbench } from "./sql-workbench";
import {
  parseCargoList,
  parseGoList,
  parseJestList,
  parsePytestCollect,
  parseTestOutcomes,
  type DiscoveredFile,
  type DiscoveredTest,
} from "./test-discovery";
import {
  formatLaunchEnv,
  parseLaunchEnv,
  resolveLaunchCwd,
  sanitizeLaunchConfigs,
  validateLaunchConfigName,
  type LaunchConfig,
} from "./launch-configs";
import { builtinCompletionsFor, wordCompletionOptions } from "./builtin-completions";
import {
  bracketMatching,
  defaultHighlightStyle,
  foldGutter,
  foldKeymap,
  indentOnInput,
  LanguageDescription,
  syntaxHighlighting,
} from "@codemirror/language";
import {
  getSearchQuery,
  highlightSelectionMatches,
  openSearchPanel,
  searchKeymap,
  searchPanelOpen,
} from "@codemirror/search";
import { languages } from "@codemirror/language-data";
import { oneDark } from "@codemirror/theme-one-dark";
import { forceLinting, lintGutter, lintKeymap } from "@codemirror/lint";
import type { Diagnostic } from "@codemirror/lint";
import { open, save } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getAllWebviewWindows } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { basicLinter, diagnosticsAvailability, setDiagnosticsLanguage } from "./diagnostics";
import { sentinelDiagnosticsForState } from "./sentinel/diagnostics";
import {
  lspActivate,
  lspComplete,
  lspDiagnosticsForActive,
  lspDocumentChanged,
  lspFindReferences,
  lspFormatDocument,
  lspGoToDefinition,
  lspHoverExtension,
  lspIsActive,
  lspPositionToOffset,
  lspCodeActions,
  lspCodeActionsAvailable,
  lspExecuteCommand,
  lspRenameSymbol,
  lspWorkspaceSymbols,
  lspWorkspaceSymbolsAvailable,
  normalizeWorkspaceEdit,
  scheduleInlayHints,
  scheduleSemanticTokens,
  scheduleSignatureHelp,
  signatureHelpExtension,
  semanticTokensExtension,
  inlayHintsExtension,
  lspStatusText,
  setLspDefinitionHandler,
  setLspNotifier,
  setLspStatusListener,
  type LspPosition,
  type LspLocation,
  type LspRange,
  type LspWorkspaceSymbol,
  type LspCodeAction,
} from "./lsp";
import { openBinaryUi } from "./binary-preview";
import { openErrorRulesDialog } from "./error-rules-ui";
import { measure, LABEL } from "./meter";
import type { Reading } from "./meter";
import { openPdf, isPdfFocused, initPdfPane } from "./pdf";
import { clearExtensionThemePreference, initExtensions, installedSnippets } from "./extensions";
import { chooseWorkspace, createExplorerEntry, initArchitectureExplorer, openQuickOpen, openObservatory, openRecentWorkspace, openWorkspace, rememberRecent, selectExplorerPath, setExplorerIconPack } from "./architecture";
import { currentWorkspace, markWorkspaceIndexing, subscribeWorkspace } from "./workspace";
import { sameWorkspaceRoot } from "./workspace-paths";
import { initCommandPalette, openCommandPalette } from "./command-palette";
import { initAiPasteUi, openAiPasteDialog } from "./ai-paste";
import type { AiPasteMode } from "./ai-paste";
import { detectLanguageNameFromContent, refineLanguageByContent } from "./language-detect";
import { collectOutline } from "./outline";
import { initSourceControl, openSourceControl } from "./source-control";
import type { OutlineSymbol } from "./outline";
import { parseLineNumber } from "./editor-navigation";
import { buildTheme, applyUi, resetUi } from "./theme";
import type { ThemeDef } from "./theme";
import { builtinThemes, DEFAULT_BUILTIN_THEME } from "./ui/theme-presets";
import type { BuiltinThemeId } from "./ui/theme-presets";
import {
  fileNameFromPath,
  isAndroid,
  readFileSnapshot,
  writeText,
} from "./platform";
import type { CheckedWriteResult } from "./platform";
import { isReadOnlyAppImagePath } from "./workspace-paths";
import { ErrorChronicleBridge } from "./error-chronicle";
import { isImagePath } from "./canvas/image-core";
import { getWindowValue, removeWindowValue, setWindowValue } from "./window-state";
import {
  documentKey,
  DocumentTabRegistry,
  findDocumentIndex,
  nextDocumentIndex,
  parseWindowTabsSession,
} from "./document-tabs";
import type { DocumentTabSession } from "./document-tabs";
import {
  editorShortcutBindings,
  initShortcutsUi,
  installGlobalShortcuts,
  openShortcutsDialog,
  registerShortcuts,
} from "./shortcuts";
import type { Shortcut } from "./shortcuts";

const langCompartment = new Compartment();
const themeCompartment = new Compartment();
const wrapCompartment = new Compartment();
let wordWrap = localStorage.getItem("talos.word-wrap") === "true";
let editorFontSize = Number(localStorage.getItem("talos.editor-font-size")) || 0;
let suggestedName: string | undefined;
let currentPath: string | null = null;
// Tracks the active document even when it is not an editor tab (PDF, image,
// binary preview). The breadcrumb follows this instead of sticking to the last
// text file while another kind of document is open.
let breadcrumbPath: string | null = null;
let diskRevision: string | null = null;
let dirty = false;
let savedDoc: Text | null = null;
let currentLanguageName = "";
interface EditorTab extends DocumentTabSession {
  id: number;
  state: EditorState;
  savedDoc: Text | null;
  revision: string | null;
  dirty: boolean;
  languageName: string;
  // Set only when the user picks a mode from the Set language dialog. Automatic
  // detection must not replace an explicit choice.
  languageManual?: boolean;
  problemRows: Row[];
  runProblemRows?: Row[];
  verifiedBaseline?: VerificationBaseline;
}

const tabRegistry = new DocumentTabRegistry<EditorTab>();
const editorTabs = tabRegistry.openTabs;
const recentlyClosedTabs = tabRegistry.closedTabs;
let activeTab: EditorTab | null = null;
let nextTabId = 1;
let tabSessionTimer = 0;
let view: EditorView;
let splitView: EditorView | null = null;
let splitTab: EditorTab | null = null;
const WELCOME_TEXT = "Welcome to Talos\n\nOpen a file with Ctrl+O, save with Ctrl+S, run with F5.\n";
let android = false;
let productName = "Talos Crest";
let lastNativeTitle = "";
let layoutPreference: LayoutPreference = parseLayoutPreference(getWindowValue("talos.layout-mode"));
let activeLayoutMode: LayoutMode = "medium";
let layoutSyncFrame = 0;
let editorMeasureFrame = 0;
let layoutSignature = "";
// A Source Control commit must never switch the bottom panel to Output or
// trigger the editor's Run command. Source Control brackets its Git work with
// this event so layout/run handlers can stay out of the way.
let sourceControlBusy = false;
let previousNavBeforeSourceControl: string | null = null;
let explorerWasOpenBeforeSourceControl = false;
document.addEventListener("talos:source-control-busy", (event) => {
  sourceControlBusy = (event as CustomEvent<boolean>).detail === true;
});

const $ = (id: string) => document.getElementById(id)!;

// Error memory uses the existing Chronicle IPC only; the root getter keeps
// observations bound to the workspace that was active when they happened.
const errorChronicle = new ErrorChronicleBridge({
  root: () => getWindowValue("talos.workspace-root"),
});

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
};

// Defer non-essential work until the browser has a free moment. The timeout
// guarantees the callback still runs when an engine never reports idle time.
function whenIdle(callback: () => void, timeout = 500) {
  const idle = (window as IdleWindow).requestIdleCallback;
  if (typeof idle === "function") idle(callback, { timeout });
  else window.setTimeout(callback, 0);
}

// Layout work is coalesced into one animation frame. It must never run from the
// CodeMirror update listener, which is the keystroke-critical path.
function scheduleEditorMeasure() {
  if (editorMeasureFrame) return;
  editorMeasureFrame = requestAnimationFrame(() => {
    editorMeasureFrame = 0;
    view?.requestMeasure?.();
    scheduleMinimapDraw();
  });
}

function currentAppSize() {
  const bounds = $("app").getBoundingClientRect();
  return {
    width: bounds.width || window.innerWidth,
    height: bounds.height || window.innerHeight,
  };
}

function chromeHeightExcludingPanel(): number {
  const appHeight = currentAppSize().height;
  const mainHeight = $("main").getBoundingClientRect().height;
  const panel = $("panel");
  const panelVisible = !panel.classList.contains("hidden") &&
    !$("editor-region").classList.contains("panel-maximized");
  const panelHeight = panelVisible ? panel.getBoundingClientRect().height : 0;
  const splitterHeight = panelVisible ? $("panel-splitter").getBoundingClientRect().height : 0;
  return Math.max(0, appHeight - mainHeight - panelHeight - splitterHeight);
}

function visibleSidePanes(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("#main > .side-pane:not(.hidden)"));
}

function preferredSidePane(): HTMLElement | null {
  const panes = visibleSidePanes();
  if (panes.length <= 1) return panes[0] ?? null;
  const marked = panes.find((pane) => pane.id === $("main").dataset.activeSidePane);
  const chosen = marked ?? panes[panes.length - 1];
  for (const pane of panes) {
    if (pane !== chosen) pane.classList.add("hidden");
  }
  return chosen;
}

function sidePaneAxis(): LayoutAxis {
  return window.matchMedia("(max-width: 700px)").matches ? "y" : "x";
}

function applyPanelSize(mode: LayoutMode) {
  const panel = $("panel");
  const splitter = $("panel-splitter");
  if (panel.classList.contains("hidden") || $("editor-region").classList.contains("panel-maximized")) return;
  const stored = Number(getWindowValue("talos.panel-size"));
  const preferred = Number.isFinite(stored) && stored > 0 ? stored : 280;
  const viewportHeight = currentAppSize().height;
  const chrome = chromeHeightExcludingPanel();
  const min = clampPanelSize(0, viewportHeight, chrome, mode);
  const max = clampPanelSize(Number.MAX_SAFE_INTEGER, viewportHeight, chrome, mode);
  const next = clampPanelSize(preferred, viewportHeight, chrome, mode);
  const current = Number.parseFloat(panel.style.flexBasis) || panel.getBoundingClientRect().height;
  if (!Number.isFinite(current) || Math.abs(current - next) >= 1) panel.style.flexBasis = `${next}px`;
  splitter.setAttribute("aria-valuemin", String(min));
  splitter.setAttribute("aria-valuemax", String(max));
  splitter.setAttribute("aria-valuenow", String(next));
  splitter.setAttribute("aria-orientation", "horizontal");
}

const themeIds = Object.keys(builtinThemes) as BuiltinThemeId[];
const themeMigrationKey = "talos.theme-industrial-migration";
const savedTheme = localStorage.getItem("talos.theme");
// An earlier build rewrote the saved "talos-dark" preference to the new
// industrial default. Restore it for users who never explicitly picked a new
// theme; any explicit selection marks the preference as settled.
const wasAutoMigrated = localStorage.getItem(themeMigrationKey) === "1" && savedTheme === DEFAULT_BUILTIN_THEME;
const restoredTheme = wasAutoMigrated ? "talos-dark" : savedTheme;
let activeBuiltinTheme: BuiltinThemeId = themeIds.includes(restoredTheme as BuiltinThemeId)
  ? (restoredTheme as BuiltinThemeId)
  : DEFAULT_BUILTIN_THEME;
if (wasAutoMigrated) localStorage.setItem("talos.theme", activeBuiltinTheme);
localStorage.setItem(themeMigrationKey, "2");

function applyBuiltinTheme(id: BuiltinThemeId, persist = true) {
  activeBuiltinTheme = id;
  document.documentElement.dataset.theme = id;
  ($("theme-select") as HTMLSelectElement).value = id;
  const def = builtinThemes[id];
  resetUi();
  applyUi(def.ui ?? {});
  reconfigureTabThemes(buildTheme(def));
  if (persist) {
    localStorage.setItem("talos.theme", id);
    localStorage.setItem(themeMigrationKey, "2");
  }
}

/**
 * Swap the editor state without losing the reader's place.
 *
 * `EditorView.setState()` builds a fresh viewport and schedules its own
 * measure. That measure can conclude the editor is scrolled to the bottom and
 * snap to the end of the document, so a plain synchronous `scrollTop` write is
 * not enough. Re-apply the offset after the measure, but only while the same
 * document is still active. Without this, tab switches, theme changes, word
 * wrap toggles, and the language reload that follows a save all jump away
 * from where the user was reading.
 */
function restoreEditorScroll(scrollTop: number, scrollLeft: number, tab: EditorTab | null): void {
  view.scrollDOM.scrollTop = scrollTop;
  view.scrollDOM.scrollLeft = scrollLeft;
  requestAnimationFrame(() => {
    if (activeTab !== tab) return;
    view.scrollDOM.scrollTop = scrollTop;
    view.scrollDOM.scrollLeft = scrollLeft;
  });
}

function reconfigureTabThemes(theme: ReturnType<typeof buildTheme>) {
  const scrollTop = view.scrollDOM.scrollTop;
  const scrollLeft = view.scrollDOM.scrollLeft;
  for (const tab of editorTabs) {
    tab.state = tab.state.update({
      effects: themeCompartment.reconfigure(theme),
    }).state;
  }
  if (activeTab) {
    view.setState(activeTab.state);
    restoreEditorScroll(scrollTop, scrollLeft, activeTab);
    syncHistoryButtons(view.state);
  }
}

const editorFonts: Record<string, string> = {
  default: '"Cascadia Code", "SFMono-Regular", Consolas, "Liberation Mono", monospace',
  cascadia: '"Cascadia Code", "SFMono-Regular", Consolas, monospace',
  jetbrains: '"JetBrains Mono", "SFMono-Regular", Consolas, monospace',
  consolas: 'Consolas, "Liberation Mono", monospace',
  menlo: 'Menlo, Monaco, "Liberation Mono", monospace',
};

function applyEditorFont(font: string) {
  const selected = editorFonts[font] ? font : "default";
  document.documentElement.style.setProperty("--editor-font", editorFonts[selected]);
  ($("editor-font") as HTMLSelectElement).value = selected;
  scheduleEditorMeasure();
}

const MIN_EDITOR_FONT_SIZE = 9;
const MAX_EDITOR_FONT_SIZE = 28;

function applyEditorFontSize(size: number) {
  const fallback = window.matchMedia("(max-width: 700px)").matches ? 15 : 13;
  const next = Math.min(
    MAX_EDITOR_FONT_SIZE,
    Math.max(MIN_EDITOR_FONT_SIZE, Number.isFinite(size) && size > 0 ? Math.round(size) : fallback),
  );
  editorFontSize = next;
  document.documentElement.style.setProperty("--editor-font-size", `${next}px`);
  localStorage.setItem("talos.editor-font-size", String(next));
  scheduleEditorMeasure();
}

function adjustEditorFontSize(delta: number) {
  applyEditorFontSize((editorFontSize || 13) + delta);
}

function resetEditorFontSize() {
  applyEditorFontSize(0);
}

const UI_SCALE_VALUES = [1, 1.1, 1.25, 1.5];

function applyUiScale(scale: number) {
  const next = UI_SCALE_VALUES.find((value) => Math.abs(value - scale) < 0.001) ?? 1;
  document.documentElement.style.setProperty("--ui-scale", String(next));
  localStorage.setItem("talos.ui-scale", String(next));
  ($("ui-scale") as HTMLSelectElement).value = String(next);
  scheduleEditorMeasure();
}

function setWordWrap(enabled: boolean) {
  wordWrap = enabled;
  const extension = enabled ? EditorView.lineWrapping : [];
  const scrollTop = view.scrollDOM.scrollTop;
  const scrollLeft = view.scrollDOM.scrollLeft;
  for (const tab of editorTabs) {
    tab.state = tab.state.update({ effects: wrapCompartment.reconfigure(extension) }).state;
  }
  if (activeTab) {
    view.setState(activeTab.state);
    restoreEditorScroll(scrollTop, scrollLeft, activeTab);
    syncHistoryButtons(view.state);
    view.focus();
  }
  localStorage.setItem("talos.word-wrap", String(enabled));
  say(`Word wrap ${enabled ? "on" : "off"}`);
}

function toggleWordWrap() {
  setWordWrap(!wordWrap);
}

// Comparing whole document trees on every keystroke is needlessly expensive.
// A length mismatch already proves the document is dirty; only run the full
// comparison when the lengths are equal (for example after undoing back to
// the saved snapshot).
function documentIsDirty(doc: Text): boolean {
  if (savedDoc === null) return true;
  if (doc.length !== savedDoc.length) return true;
  return !savedDoc.eq(doc);
}

function tabIsDirty(tab: EditorTab, doc: Text): boolean {
  if (tab.savedDoc === null) return true;
  if (doc.length !== tab.savedDoc.length) return true;
  return !tab.savedDoc.eq(doc);
}

// Talos Calc is loaded on demand. Nothing from its parser or UI is evaluated
// while the editor is handling keystrokes.
type CalcUiModule = typeof import("./calc/calc-ui");
let calcUiModulePromise: Promise<CalcUiModule> | null = null;

function currentSelection(): string | undefined {
  if (!view) return undefined;
  const range = view.state.selection.main;
  if (range.empty) return undefined;
  const text = view.state.doc.sliceString(range.from, range.to).trim();
  return text || undefined;
}

function insertCalcResult(text: string): void {
  if (!view) return;
  const range = view.state.selection.main;
  view.dispatch({
    changes: { from: range.from, to: range.to, insert: text },
    selection: { anchor: range.from + text.length },
    scrollIntoView: true,
  });
  view.focus();
}

// Shared insertion path for pasted AI/clipboard code. "cursor" replaces the
// selection when there is one, matching standard paste behaviour.
function insertPastedCode(text: string, mode: AiPasteMode): void {
  if (!view) return;
  if (mode === "new-file") {
    showNewUntitledTab(null, text);
    return;
  }
  if (mode === "replace-document") {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      selection: { anchor: text.length },
      scrollIntoView: true,
    });
    view.focus();
    return;
  }
  const range = view.state.selection.main;
  view.dispatch({
    changes: { from: range.from, to: range.to, insert: text },
    selection: { anchor: range.from + text.length },
    scrollIntoView: true,
  });
  view.focus();
}

async function openCalcUi(initialExpression?: string): Promise<void> {
  calcUiModulePromise ??= import("./calc/calc-ui");
  const module = await calcUiModulePromise;
  module.openCalc(initialExpression, { onInsertResult: insertCalcResult });
}

// Talos Canvas is equally lazy: opening it never costs the editor keystroke
// path anything, and image codecs/workers are created only on demand.
type CanvasUiModule = typeof import("./canvas/canvas-ui");
let canvasUiModulePromise: Promise<CanvasUiModule> | null = null;

async function openCanvasUi(path?: string): Promise<void> {
  canvasUiModulePromise ??= import("./canvas/canvas-ui");
  const module = await canvasUiModulePromise;
  module.openCanvas(path);
  setActiveNav("canvas");
}

// Talos Sentinel is local-first and on-demand. It never scans on keystrokes.
type SentinelUiModule = typeof import("./sentinel/sentinel-ui");
let sentinelUiModulePromise: Promise<SentinelUiModule> | null = null;
async function openSentinelUi(): Promise<void> {
  sentinelUiModulePromise ??= import("./sentinel/sentinel-ui");
  const module = await sentinelUiModulePromise;
  module.initSentinel(
    () => ({ path: currentPath, text: view.state.doc.toString() }),
    {
      onOpenFinding: (file, line, column) => {
        void guard(async () => {
          await openAny(file);
          if (line) {
            const targetLine = view.state.doc.line(Math.min(line, view.state.doc.lines));
            const anchor = Math.min(targetLine.from + Math.max(0, (column ?? 1) - 1), targetLine.to);
            view.dispatch({ selection: { anchor }, scrollIntoView: true, effects: EditorView.scrollIntoView(anchor, { y: "center" }) });
            view.focus();
          }
        });
      },
    },
  );
  await module.openSentinel(currentPath, view.state.doc.toString());
}

// Every keyboard shortcut lives here. "editor" entries are installed through
// CodeMirror's keymap so they can override CodeMirror defaults; "app" entries
// are handled globally so they work from the outline, dialogs, and toolbars.
const SHORTCUTS: Shortcut[] = [
  { id: "file.new", label: "New file", keys: "Mod+N", group: "File", run: () => showNewUntitledTab() },
  { id: "file.open", label: "Open file", keys: "Mod+O", group: "File", run: () => void guard(openFile) },
  { id: "file.save", label: "Save", keys: "Mod+S", group: "File", run: () => void guard(() => saveFile()) },
  {
    id: "file.save-as",
    label: "Save as",
    keys: "Mod+Shift+S",
    group: "File",
    run: () => void guard(() => saveFile(true)),
  },
  {
    id: "file.close-tab",
    label: "Close tab",
    keys: "Mod+W",
    group: "File",
    run: () => {
      if (activeTab) void guard(() => closeEditorTab(activeTab!));
    },
  },
  { id: "file.reopen-tab", label: "Reopen closed tab", keys: "Mod+Shift+T", group: "File", run: () => reopenEditorTab() },
  {
    id: "file.new-window",
    label: "New window",
    keys: "Mod+Shift+N",
    group: "File",
    run: () => void guard(() => openNewWindow()),
  },
  { id: "file.open-pdf", label: "Open PDF", keys: "Mod+Shift+P", group: "File", run: () => void guard(openPdfDialog) },
  {
    id: "file.open-binary",
    label: "Open binary file (hex preview)",
    keys: "",
    group: "File",
    run: () => void guard(openBinaryDialog),
  },

  { id: "edit.undo", label: "Undo", keys: "Mod+Z", group: "Edit", scope: "editor", run: () => void undo(view) },
  { id: "edit.redo", label: "Redo", keys: "Mod+Shift+Z", group: "Edit", scope: "editor", run: () => void redo(view) },
  { id: "edit.redo-alt", label: "Redo (alternate)", keys: "Mod+Y", group: "Edit", scope: "editor", run: () => void redo(view) },
  { id: "edit.find", label: "Find", keys: "Mod+F", group: "Edit", scope: "editor", run: () => void openSearchPanel(view) },
  {
    id: "edit.replace",
    label: "Find and replace",
    keys: "Mod+H",
    group: "Edit",
    scope: "editor",
    run: () => {
      openSearchPanel(view);
      view.dom.querySelector<HTMLInputElement>('.cm-search input[name="replace"]')?.focus();
    },
  },
  { id: "edit.comment", label: "Toggle line comment", keys: "Mod+/", group: "Edit", scope: "editor", run: () => void toggleComment(view) },
  { id: "edit.complete", label: "Show completion", keys: "Ctrl+Space", group: "Edit", scope: "editor", run: () => void startCompletion(view) },
  { id: "edit.format", label: "Format document", keys: "Shift+Alt+F", group: "Edit", scope: "editor", run: () => void guard(async () => { await formatCurrentDocument(); }) },
  { id: "edit.set-language", label: "Set language mode", keys: "", group: "Edit", run: () => openSetLanguageDialog() },
  {
    id: "edit.insert-code",
    label: "Insert Ollama/clipboard code into file",
    keys: "Mod+Shift+V",
    group: "Edit",
    terminalSafe: true,
    run: () => openAiPasteDialog(),
  },

  { id: "navigate.quick-open", label: "Quick Open", keys: "Mod+P", group: "Navigate", run: () => openQuickOpen() },
  { id: "navigate.goto-line", label: "Go to line", keys: "Mod+G", group: "Navigate", scope: "editor", run: () => openGotoLine() },
  { id: "navigate.goto-symbol", label: "Go to symbol", keys: "Mod+Shift+O", group: "Navigate", run: () => openGotoSymbol() },
  { id: "navigate.workspace-symbol", label: "Go to symbol in workspace", keys: "Mod+T", group: "Navigate", run: () => openWorkspaceSymbols() },
  { id: "navigate.definition", label: "Go to definition", keys: "F12", group: "Navigate", scope: "editor", run: () => void goToDefinitionAtCursor() },
  { id: "navigate.references", label: "Find references", keys: "Shift+F12", group: "Navigate", scope: "editor", run: () => void guard(findReferencesAtCursor) },
  { id: "edit.rename-symbol", label: "Rename symbol", keys: "F2", group: "Edit", scope: "editor", run: () => void guard(renameSymbolAtCursor) },
  { id: "edit.quick-fix", label: "Quick fix / code actions", keys: "Mod+.", group: "Edit", scope: "editor", run: () => void guard(showCodeActions) },

  { id: "view.command-palette", label: "Command palette", keys: "Mod+K", group: "View", run: () => openCommandPalette() },
  { id: "view.terminal", label: "Focus integrated terminal", keys: "Mod+`", group: "View", run: () => openTerminalUi() },
  { id: "view.panel", label: "Toggle bottom panel", keys: "Mod+J", group: "View", run: () => togglePanel() },
  { id: "view.outline", label: "Toggle outline", keys: "Mod+B", group: "View", run: () => toggleOutline() },
  { id: "view.architecture", label: "Architecture explorer", keys: "Mod+Shift+E", group: "View", run: () => $("btn-architecture").click() },
  { id: "view.source-control", label: "Source Control", keys: "Mod+Shift+G", group: "View", run: () => void guard(openSourceControl) },
  { id: "view.zoom-in", label: "Increase editor font", keys: "Mod+=", group: "View", run: () => adjustEditorFontSize(1) },
  { id: "view.zoom-in-plus", label: "Increase editor font (plus key)", keys: "Mod+Shift+=", group: "View", run: () => adjustEditorFontSize(1) },
  { id: "view.zoom-out", label: "Decrease editor font", keys: "Mod+-", group: "View", run: () => adjustEditorFontSize(-1) },
  { id: "view.zoom-reset", label: "Reset editor font size", keys: "Mod+0", group: "View", run: () => resetEditorFontSize() },
  { id: "view.word-wrap", label: "Toggle word wrap", keys: "Alt+Z", group: "View", run: () => toggleWordWrap() },

  { id: "tabs.next", label: "Next tab", keys: "Mod+Tab", group: "Tabs", run: () => switchEditorTab(1) },
  { id: "tabs.previous", label: "Previous tab", keys: "Mod+Shift+Tab", group: "Tabs", run: () => switchEditorTab(-1) },
  ...Array.from({ length: 9 }, (_, index): Shortcut => ({
    id: `tabs.${index + 1}`,
    label: `Activate tab ${index + 1}`,
    keys: `Mod+${index + 1}`,
    group: "Tabs",
    run: () => activateEditorTab(editorTabs[index]),
  })),

  { id: "tools.calc", label: "Open Talos Calc", keys: "Mod+Shift+C", group: "Tools", run: () => void guard(() => openCalcUi()) },
  { id: "tools.sentinel", label: "Talos Sentinel: security scan", keys: "Alt+Shift+S", group: "Tools", run: () => void guard(openSentinelUi) },
  { id: "tools.opencode-mini", label: "Open OpenCode assistant", keys: "Alt+Shift+O", group: "Tools", run: () => void guard(() => toggleOpenCodePane(true)) },
  { id: "tools.database", label: "SQL Workbench: database and spreadsheet", keys: "", group: "Tools", run: () => openSqlWorkbench() },
  {
    id: "tools.calc-selection",
    label: "Evaluate selection in Talos Calc",
    keys: "Alt+C",
    group: "Tools",
    scope: "editor",
    run: () => void guard(() => openCalcUi(currentSelection())),
  },
  { id: "tools.canvas", label: "Open Talos Canvas", keys: "Mod+Shift+I", group: "Tools", run: () => void guard(() => openCanvasUi()) },
  {
    id: "tools.error-rules",
    label: "Custom Error Detection Rules",
    keys: "",
    group: "Tools",
    run: () => openErrorRulesDialog(),
  },

  // Canvas-local tool keys are handled by canvas-ui while its workspace is
  // visible. They are registered here so F1 documents them, without run
  // handlers that would fire when Canvas is closed.
  { id: "canvas.select", label: "Canvas: select tool", keys: "V", group: "Canvas" },
  { id: "canvas.crop", label: "Canvas: crop tool", keys: "C", group: "Canvas" },
  { id: "canvas.pan", label: "Canvas: pan tool", keys: "H", group: "Canvas" },
  { id: "canvas.zoom", label: "Canvas: zoom tool", keys: "Z", group: "Canvas" },
  { id: "canvas.brush", label: "Canvas: brush tool", keys: "B", group: "Canvas" },
  { id: "canvas.eraser", label: "Canvas: eraser tool", keys: "X", group: "Canvas" },
  { id: "canvas.line", label: "Canvas: line tool", keys: "L", group: "Canvas" },
  { id: "canvas.rect", label: "Canvas: rectangle tool", keys: "R", group: "Canvas" },
  { id: "canvas.ellipse", label: "Canvas: ellipse tool", keys: "O", group: "Canvas" },
  { id: "canvas.arrow", label: "Canvas: arrow annotation", keys: "A", group: "Canvas" },
  { id: "canvas.triangle", label: "Canvas: triangle tool", keys: "N", group: "Canvas" },
  { id: "canvas.star", label: "Canvas: star tool", keys: "S", group: "Canvas" },
  { id: "canvas.polygon", label: "Canvas: polygon tool", keys: "P", group: "Canvas" },
  { id: "canvas.callout", label: "Canvas: numbered callout", keys: "K", group: "Canvas" },
  { id: "canvas.highlight", label: "Canvas: highlight region", keys: "Y", group: "Canvas" },
  { id: "canvas.measure", label: "Canvas: pixel measurement", keys: "M", group: "Canvas" },
  { id: "canvas.eyedropper", label: "Canvas: color eyedropper", keys: "I", group: "Canvas" },
  { id: "canvas.text", label: "Canvas: text tool", keys: "T", group: "Canvas" },
  { id: "canvas.brush-smaller", label: "Canvas: decrease brush size", keys: "[", group: "Canvas" },
  { id: "canvas.brush-larger", label: "Canvas: increase brush size", keys: "]", group: "Canvas" },
  { id: "canvas.fit", label: "Canvas: fit image to screen", keys: "0", group: "Canvas" },
  { id: "canvas.apply-crop", label: "Canvas: apply crop selection", keys: "Enter", group: "Canvas" },
  { id: "canvas.clear-crop", label: "Canvas: clear crop selection or close Canvas", keys: "Escape", group: "Canvas" },

  { id: "run.file", label: "Run file", keys: "F5", group: "Run", run: () => void guard(runFile) },
  { id: "debug.start", label: "Start Debugging", keys: "Mod+Shift+D", group: "Run", run: () => void guard(startPythonDebug) },
  { id: "debug.breakpoint", label: "Toggle breakpoint", keys: "F9", group: "Run", scope: "editor", run: () => {
    const line = view.state.doc.lineAt(view.state.selection.main.head).number;
    toggleBreakpointAt(view, line);
  } },
  { id: "debug.step-over", label: "Step over", keys: "F10", group: "Run", run: () => void guard(() => debugStep("next")) },
  { id: "debug.step-in", label: "Step into", keys: "F11", group: "Run", run: () => void guard(() => debugStep("stepIn")) },
  { id: "debug.step-out", label: "Step out", keys: "Shift+F11", group: "Run", run: () => void guard(() => debugStep("stepOut")) },
  { id: "debug.stop", label: "Stop debugging", keys: "Shift+F5", group: "Run", run: () => void guard(() => debugStep("stop")) },
  { id: "run.file-editor", label: "Run file from editor", keys: "Mod+Enter", group: "Run", scope: "editor", run: () => void guard(runFile) },
  { id: "run.build", label: "Build file", keys: "Mod+Shift+B", group: "Run", run: () => void guard(buildFile) },

  { id: "help.shortcuts", label: "Keyboard shortcuts", keys: "F1", group: "Help", run: () => openShortcutsDialog() },
  { id: "help.shortcuts-alt", label: "Keyboard shortcuts (alternate)", keys: "Mod+Shift+/", group: "Help", run: () => openShortcutsDialog() },
];

const paletteCommands = SHORTCUTS
  .filter((shortcut) => shortcut.run && shortcut.scope !== "editor" && !shortcut.id.startsWith("canvas."))
  .map((shortcut) => ({
    id: shortcut.id,
    label: shortcut.label,
    category: shortcut.group,
    keys: shortcut.keys,
    description: `${shortcut.group} command`,
    run: shortcut.run!,
  }));

paletteCommands.push(
  {
    id: "workspace.choose",
    label: "Open Folder",
    category: "Workspace",
    keys: "",
    description: "Open a project folder; Talos reopens it automatically next time",
    run: () => void guard(() => chooseWorkspace()),
  },
  {
    id: "workspace.open-recent",
    label: "Open Recent Workspace",
    category: "Workspace",
    keys: "",
    description: "Choose a previously opened project folder",
    run: () => openRecentWorkspace(),
  },
  {
    id: "view.chronicle",
    label: "Open Talos Chronicle",
    category: "Talos",
    keys: "",
    description: "Browse indexed project history, evidence, and decisions",
    run: () => void guard(() => openChronicleUi()),
  },
  {
    id: "view.observatory",
    label: "Open Talos Observatory",
    category: "Talos",
    keys: "",
    description: "Explore the current project's dependencies and architecture",
    run: () => openObservatory(),
  },
  {
    id: "tools.ollama",
    label: "Run Ollama model in terminal",
    category: "Tools",
    keys: "",
    description: "Type ollama run <model> into the integrated terminal",
    run: () => runOllamaInTerminal(),
  },
  {
    id: "tools.opencode-mini",
    label: "Open OpenCode assistant",
    category: "Tools",
    keys: "",
    description: "OpenCode's web interface in a right-hand pane at this project",
    run: () => void guard(() => toggleOpenCodePane(true)),
  },
  {
    id: "view.split-editor",
    label: "Split Editor Right",
    category: "View",
    keys: "",
    description: "Open a second editor pane beside the first (another tab, switchable from its dropdown)",
    run: () => void guard(() => toggleSplitEditor()),
  },
  {
    id: "navigate.workspace-symbol",
    label: "Go to Symbol in Workspace",
    category: "Navigate",
    keys: "",
    description: "Search symbols across the whole project via the language server",
    run: () => openWorkspaceSymbols(),
  },
  {
    id: "edit.quick-fix",
    label: "Quick Fix",
    category: "Edit",
    keys: "",
    description: "Show language-server quick fixes and refactorings at the cursor",
    run: () => void guard(showCodeActions),
  },
  {
    id: "debug.start-file",
    label: "Start Debugging",
    category: "Run",
    keys: "",
    description: "Launch the current Python or JavaScript/TypeScript file under the debugger (breakpoints on the gutter, F9)",
    run: () => void guard(startPythonDebug),
  },
  {
    id: "launch.new",
    label: "Launch Configuration: New…",
    category: "Run",
    keys: "",
    description: "Save named Run/Debug settings (args, env vars, working directory)",
    run: () => openLaunchConfigDialog(null),
  },
  {
    id: "launch.edit",
    label: "Launch Configuration: Edit Active…",
    category: "Run",
    keys: "",
    description: "Edit the currently selected launch configuration",
    run: () => {
      const active = activeLaunchConfig();
      if (active) openLaunchConfigDialog(active);
      else say("No launch configuration is active — pick one in the header selector first.");
    },
  },
  {
    id: "launch.delete",
    label: "Launch Configuration: Delete Active",
    category: "Run",
    keys: "",
    description: "Delete the currently selected launch configuration",
    run: () => deleteActiveLaunchConfig(),
  },
  {
    id: "ext.validate",
    label: "Validate Extension Manifest",
    category: "Tools",
    keys: "",
    description: "Check the current file against the extension manifest rules",
    run: () => void guard(validateExtensionManifest),
  },
  {
    id: "tests.open",
    label: "Open Test Explorer",
    category: "Run",
    keys: "",
    description: "Discover and run this workspace's tests in the side pane",
    run: () => toggleTestPane(true),
  },
  {
    id: "tests.refresh",
    label: "Refresh Tests",
    category: "Run",
    keys: "",
    description: "Rediscover tests in this workspace",
    run: () => {
      toggleTestPane(true);
      void discoverTests();
    },
  },
);

initCommandPalette(paletteCommands, (error) => say(`Command failed: ${String(error)}`));

function openChronicleUi() {
  return import("./chronicle").then((module) => module.openChronicle());
}

let terminalModule: typeof import("./terminal") | null = null;

async function ensureTerminal(focus = false): Promise<void> {
  try {
    if (!terminalModule) terminalModule = await import("./terminal");
    await terminalModule.activateTerminal({
      getCwd: () => getWindowValue("talos.workspace-root"),
      reportError: (error: unknown) => say(`Terminal: ${String(error)}`),
      insertCode: (text: string) => insertPastedCode(text, "cursor"),
    });
    if (focus) terminalModule.focusTerminal();
  } catch (error) {
    say(`Could not load terminal: ${String(error)}`);
  }
}

function openTerminalUi(): Promise<void> {
  showPanel(true);
  showTab("terminal");
  return ensureTerminal(true);
}

async function runOllamaInTerminal(): Promise<void> {
  showPanel(true);
  showTab("terminal");
  await ensureTerminal();
  await terminalModule?.runOllamaModel();
}

function say(text: string) {
  $("msg").textContent = text;
}

function languageFromFileName(fileName: string): string {
  if (fileName.toLowerCase().endsWith(".pdf")) return "PDF";
  if (isImagePath(fileName)) return "Image";
  return LanguageDescription.matchFilename(languages, fileName)?.name ?? "Plain text";
}

function activeFileGlyph(language: string, fileName: string): string {
  const lang = language.trim().toLowerCase();
  const extension = fileName.includes(".") ? (fileName.split(".").pop() ?? "").toLowerCase() : "";
  if (lang === "python" || extension === "py") return "PY";
  if (lang === "typescript" || ["ts", "tsx"].includes(extension)) return "TS";
  if (lang === "javascript" || ["js", "jsx", "mjs", "cjs"].includes(extension)) return "JS";
  if (lang === "rust" || extension === "rs") return "RS";
  if (lang === "java" || extension === "java") return "JV";
  if (lang.includes("c++") || ["cpp", "cc", "cxx", "hpp"].includes(extension)) return "C++";
  if (lang === "c#" || lang === "csharp" || extension === "cs") return "C#";
  if (lang === "c" || extension === "c" || extension === "h") return "C";
  if (lang === "go" || extension === "go") return "GO";
  if (lang === "ruby" || extension === "rb") return "RB";
  if (lang === "php" || extension === "php") return "PHP";
  if (lang === "r" || extension === "r") return "R";
  if (lang === "perl" || ["pl", "pm"].includes(extension)) return "PL";
  if (lang === "lua" || extension === "lua") return "LUA";
  if (lang === "swift" || extension === "swift") return "SW";
  if (lang === "kotlin" || extension === "kt") return "KT";
  if (lang === "shell" || lang === "bash" || ["sh", "zsh", "fish"].includes(extension)) return "SH";
  if (lang === "html" || ["html", "htm"].includes(extension)) return "HT";
  if (lang === "css" || extension === "css") return "CS";
  if (lang === "json" || extension === "json") return "{}";
  if (lang === "markdown" || ["md", "markdown"].includes(extension)) return "MD";
  if (lang === "sql" || ["sql", "db"].includes(extension)) return "DB";
  if (lang === "yaml" || ["yaml", "yml"].includes(extension)) return "YM";
  if (lang === "toml" || extension === "toml") return "TM";
  if (lang === "xml" || extension === "xml") return "XM";
  if (lang === "pdf" || extension === "pdf") return "PDF";
  if (lang === "image") return "IMG";
  return "◇";
}

function updateActiveFileStatus(source = breadcrumbPath ?? currentPath ?? suggestedName ?? ""): void {
  const fileName = source ? fileNameFromPath(source) : "Working file";
  const inferred = languageFromFileName(fileName);
  const language = inferred === "Plain text" ? (currentLanguageName || inferred) : inferred;
  const status = $("active-file-status");
  status.title = source ? `${source} — ${language}` : `Unsaved working file — ${language}`;
  status.dataset.language = language.toLowerCase();
  $("active-file-icon").textContent = activeFileGlyph(language, fileName);
  $("active-file-name").textContent = fileName + (dirty ? " \u2022" : "");
  $("lang").textContent = language;
}

function renderWorkspaceStatus() {
  const state = currentWorkspace();
  const status = $("workspace-status");
  status.textContent = state.status === "opening" ? "Opening…" : (state.name ?? "No workspace");
  status.title = [
    state.message,
    state.status === "ready" ? `Watcher: ${state.watcher}` : "",
    state.indexing === "indexing" ? "Chronicle: indexing" : "",
  ].filter(Boolean).join(" · ");
  status.dataset.state = state.status;
  status.dataset.watcher = state.watcher;
  status.dataset.indexing = state.indexing;
}

subscribeWorkspace(renderWorkspaceStatus);
$("workspace-status").addEventListener("click", () => void guard(() => chooseWorkspace()));
void listen<{ phase: string }>("chronicle://progress", ({ payload }) => {
  if (["done", "error", "cancelled"].includes(payload.phase)) markWorkspaceIndexing("idle");
}).catch(() => undefined);

function updateBreadcrumbs() {
  const source = breadcrumbPath ?? currentPath ?? suggestedName ?? "";
  const parts = source.replace(/\\/g, "/").split("/").filter(Boolean);
  const visible = parts.length > 4 ? ["…", ...parts.slice(-4)] : parts;
  const label = visible.join(" / ");
  const breadcrumb = $("breadcrumb-path");
  if (breadcrumb.textContent !== label) breadcrumb.textContent = label;
  updateActiveFileStatus(source);
}

function refreshTitle() {
  const path = currentPath && android ? fileNameFromPath(currentPath) : currentPath;
  const name = (path ?? suggestedName ?? "Working file") + (dirty ? " \u2022" : "");
  updateBreadcrumbs();
  // The in-app header identifies the active document. The native/taskbar title
  // keeps the product suffix, while the header stays compact.
  const title = path && !android ? [name, productName].join(" \u2014 ") : productName;
  const titleText = $("window-title-text");
  const displayTitle = path ? name : productName;
  if (titleText.textContent !== displayTitle) titleText.textContent = displayTitle;
  titleText.title = title;
  if (document.title === title) return;
  document.title = title;
  if (title !== lastNativeTitle) {
    lastNativeTitle = title;
    void getCurrentWindow().setTitle(title).catch((error: unknown) => {
      say(`Could not update window title: ${String(error)}`);
    });
  }
}

// ---------- Error Meter + Problems panel ----------
interface Row {
  from: number;
  to: number;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  severity: "error" | "warning" | "info" | "hint";
  source: string;
  message: string;
  path?: string | null;
}

interface WindowContext {
  initialPath: string | null;
  workspacePath: string | null;
}

interface FileSavedNotice {
  path: string;
  revision: string;
  owner: string;
}

let problemRows: Row[] = [];
// Linter rows (per-tab, refreshed on every lint) and run/build rows (from
// compiler output) merge into problemRows without wiping each other.
let linterProblemRows: Row[] = [];
let runProblemRows: Row[] = [];
let outlineTimer = 0;
let outlineCache: {
  doc: EditorState["doc"];
  language: string;
  complete: boolean;
  result: ReturnType<typeof collectOutline>;
} | null = null;
let symbolPicker: OutlineSymbol[] = [];
let symbolPickerIndex = 0;
let symbolPickerMessage = "";
let searchCountTimer = 0;
let searchCountKey = "";
let externalCheckTimer = 0;

let meterLevel = "";
let meterText = "";

function renderMeter(r: Reading) {
  if (meterLevel !== r.level) {
    meterLevel = r.level;
    $("meter").dataset.level = r.level;
  }
  $("gauge-fill").style.width = Math.max(r.score, 4) + "%";
  const label = LABEL[r.level];
  const text =
    label + " \u00b7 " + r.score + "% \u00b7 " + r.errors + " err \u00b7 " + r.warnings + " warn";
  if (meterText !== text) {
    meterText = text;
    $("meter-text").textContent = text;
  }
  $("meter").setAttribute("aria-valuenow", String(r.score));
  $("meter").setAttribute(
    "aria-valuetext",
    `${label}: ${r.score}% pressure, ${r.errors} errors, ${r.warnings} warnings`
  );
}

/** True when the path exists and is a directory. A folder must never be
 *  treated as a document to restore/open ("Is a directory" errors). */
async function pathIsDirectory(path: string): Promise<boolean> {
  try {
    return (await invoke<string | null>("path_kind", { path })) === "directory";
  } catch {
    return false;
  }
}

async function restoreEditorSession(): Promise<boolean> {
  const raw = getWindowValue("talos.editor-session");
  if (!raw) return false;
  const session = parseWindowTabsSession(raw);
  if (!session) {
    say("The saved editor session is invalid and was not restored.");
    return false;
  }
  const restore = async (saved: DocumentTabSession): Promise<EditorTab | null> => {
    try {
      // A directory can end up in a saved session (e.g. a folder passed as
      // the startup argument). Skip it silently instead of erroring.
      if (saved.path && (await pathIsDirectory(saved.path))) return null;
      let snapshot: Awaited<ReturnType<typeof readFileSnapshot>> = null;
      if (saved.path) snapshot = await readFileSnapshot(saved.path);
      if (saved.path && !snapshot && saved.contents === undefined) {
        say(`Skipped inaccessible session file: ${saved.path}`);
        return null;
      }
      const contents = saved.contents ?? snapshot?.contents ?? "";
      if (snapshot?.binary && saved.contents === undefined) {
        say(`Skipped binary session file: ${saved.path}`);
        return null;
      }
      if (snapshot?.binary) say(`Restored unsaved text for ${saved.path}; the disk file is now binary.`);
      const state = createEditorState(contents, view.state).update({
        selection: {
          anchor: Math.min(saved.anchor, contents.length),
          head: Math.min(saved.head, contents.length),
        },
      }).state;
      const dirtyBuffer = saved.contents !== undefined && saved.contents !== snapshot?.contents;
      const savedState = snapshot && !snapshot.binary
        ? EditorState.create({ doc: snapshot.contents }).doc
        : null;
      return {
        id: nextTabId++,
        path: saved.path,
        suggestedName: saved.suggestedName,
        anchor: saved.anchor,
        head: saved.head,
        scrollTop: saved.scrollTop,
        scrollLeft: saved.scrollLeft,
        state,
        savedDoc: dirtyBuffer ? savedState : state.doc,
        revision: snapshot?.revision ?? null,
        dirty: dirtyBuffer,
        languageName: "",
        problemRows: [],
      };
    } catch (error) {
      say(`Could not restore ${saved.path ?? saved.suggestedName ?? "an untitled document"}: ${String(error)}`);
      return null;
    }
  };

  // Restore tabs concurrently: each restore is an independent disk read,
  // and sequential awaits made cold start linear in the tab count.
  const restored = (await Promise.all(session.documents.map((saved) => restore(saved))))
    .filter((tab): tab is EditorTab => tab !== null);
  const restoredClosed = (await Promise.all((session.closedTabs ?? []).map((saved) => restore(saved))))
    .filter((tab): tab is EditorTab => tab !== null);
  tabRegistry.replace(restored);
  recentlyClosedTabs.push(...restoredClosed);
  if (!restored.length) return false;
  activeTab = null;
  const selected = restored[session.activeIndex] ?? restored[0];
  activateEditorTab(selected);
  try {
    await setLanguage(selected.path ?? selected.suggestedName ?? "", selected);
  } catch (error) {
    // Session restore must not fail because an optional language package is
    // unavailable; the document is already restored as plain text.
    say(`Restored ${fileNameFromPath(selected.path ?? selected.suggestedName ?? "document")} as plain text: ${String(error)}`);
  }
  return true;
}

// Converts parsed compiler diagnostics into Problems rows for the current
// document (offsets are only meaningful for the file being edited).
function parsedToRows(parsed: ParsedDiagnostic[], source: string): Row[] {
  const doc = view.state.doc;
  const currentName = currentPath ? fileNameFromPath(currentPath) : null;
  return parsed.map((diagnostic) => {
    const sameFile =
      !diagnostic.path ||
      !currentPath ||
      diagnostic.path === currentPath ||
      (currentName !== null && diagnostic.path.endsWith(`/${currentName}`));
    let from = 0;
    let to = 0;
    if (sameFile && diagnostic.line >= 1 && diagnostic.line <= doc.lines) {
      const line = doc.line(diagnostic.line);
      from = Math.min(line.from + Math.max(0, diagnostic.column - 1), line.to);
      to = from;
    }
    return {
      from,
      to,
      line: diagnostic.line,
      column: diagnostic.column,
      endLine: diagnostic.line,
      endColumn: diagnostic.column,
      severity: diagnostic.severity,
      source,
      message: diagnostic.message,
      path: diagnostic.path,
    };
  });
}

function genericProblemRow(message: string, source: string): Row {
  return {
    from: 0,
    to: 0,
    line: 1,
    column: 1,
    endLine: 1,
    endColumn: 1,
    severity: "error",
    source,
    message,
    path: currentPath,
  };
}

/** Replaces run/build-sourced problem rows and surfaces them in Problems. */
function setRunProblemRows(rows: Row[]) {
  runProblemRows = rows;
  if (activeTab) activeTab.runProblemRows = rows;
  problemRows = [...linterProblemRows, ...rows];
  if (rows.length) {
    showPanel(true);
    showTab("problems");
  }
  renderProblems();
  renderMeter(
    measure(
      problemRows.map((row) => row.severity),
      view.state.doc.lines,
    ),
  );
}

// Verified-change ledger: after edits settle, compare the diagnostics
// snapshot against the tab's baseline and record what the change fixed or
// introduced (Chronicle `verified_change` + the Impact panel below).
interface RecentVerification {
  at: number;
  path: string;
  summary: string;
  fixed: DiagnosticSnapshotRow[];
  introduced: DiagnosticSnapshotRow[];
}

const recentVerifications: RecentVerification[] = [];
let changeVerifyTimer: number | null = null;

function snapshotDiagnosticRows(): DiagnosticSnapshotRow[] {
  return linterProblemRows.map((row) => ({
    line: row.line,
    column: row.column,
    severity: row.severity,
    source: row.source,
    message: row.message,
  }));
}

function captureVerifiedBaseline() {
  if (!activeTab) return;
  activeTab.verifiedBaseline = makeBaseline(view.state.doc.toString(), snapshotDiagnosticRows(), Date.now());
}

function scheduleChangeVerification() {
  if (changeVerifyTimer !== null) window.clearTimeout(changeVerifyTimer);
  changeVerifyTimer = window.setTimeout(() => {
    changeVerifyTimer = null;
    runChangeVerification();
  }, 1_500);
}

function runChangeVerification() {
  const tab = activeTab;
  if (!tab || tab !== activeTab) return;
  // A running program's output is about to change the picture; the next
  // edit (or its completion) re-schedules naturally via doc changes.
  if (activeRunId || sourceControlBusy) return;
  const docText = view.state.doc.toString();
  // Hashing/comparing megabyte documents on every edit pause is exactly
  // the kind of sudden hitch that makes typing feel sluggish.
  if (docText.length > 1_000_000) return;
  const rows = snapshotDiagnosticRows();
  const baseline = tab.verifiedBaseline;
  if (!baseline) {
    tab.verifiedBaseline = makeBaseline(docText, rows, Date.now());
    return;
  }
  if (baseline.docHash === hashText(docText.slice(0, 200_000))) return;
  const delta = computeDelta(baseline.rows, rows);
  tab.verifiedBaseline = makeBaseline(docText, rows, Date.now());
  if (!delta.fixed.length && !delta.introduced.length) return;

  const summary = summarizeDelta(delta);
  const evidence = formatDeltaEvidence(delta);
  const path = tab.path ?? tab.suggestedName ?? null;
  recentVerifications.unshift({ at: Date.now(), path: path ?? "Working file", summary, fixed: delta.fixed, introduced: delta.introduced });
  if (recentVerifications.length > 20) recentVerifications.length = 20;
  renderChangeImpact();
  appendDebug(`✓ verified change in ${path ? fileNameFromPath(path) : "working file"}: ${summary}\n`, "dim");
  void errorChronicle.recordChangeVerification({
    path,
    summary,
    evidence,
    fixedCount: delta.fixed.length,
    introducedCount: delta.introduced.length,
  });
}

function renderChangeImpact() {
  const list = $("change-impact-list");
  if (!list) return;
  list.textContent = "";
  if (!recentVerifications.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.innerHTML = "<strong>No verified changes yet</strong><span>Edit code and pause — Talos records which diagnostics the change fixed or introduced, with evidence, in Chronicle.</span>";
    list.appendChild(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const entry of recentVerifications) {
    const details = document.createElement("details");
    details.className = "change-entry";
    const summary = document.createElement("summary");
    const time = new Date(entry.at).toLocaleTimeString();
    summary.textContent = `${time} — ${entry.path} — ${entry.summary}`;
    details.appendChild(summary);
    const pre = document.createElement("pre");
    pre.className = "change-evidence";
    pre.textContent = formatDeltaEvidence({ fixed: entry.fixed, introduced: entry.introduced, unchangedCount: 0 });
    details.appendChild(pre);
    fragment.appendChild(details);
  }
  list.appendChild(fragment);
}

function reportRunFailure(stderr: string, stdout: string, source: string, fallbackMessage: string) {
  const parsed = parseCompilerDiagnostics(`${stderr}\n${stdout}`);
  if (parsed.length) {
    setRunProblemRows(parsedToRows(parsed, source));
    return;
  }
  const lastLine =
    stderr.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).pop() ?? fallbackMessage;
  setRunProblemRows([genericProblemRow(lastLine, source)]);
}

let lastProblemsSignature = "";

function renderProblems(rows = problemRows) {
  const severity = ($("problems-severity") as HTMLSelectElement).value;
  const visible = severity === "all" ? rows : rows.filter((row) => row.severity === severity);
  // Lint batches often re-deliver identical diagnostics while typing;
  // rebuilding hundreds of DOM rows for an unchanged list is pure jank.
  const signature = `${severity}|${rows.length}|${visible
    .slice(0, 300)
    .map((r) => `${r.path ?? ""}:${r.line}:${r.column}:${r.source}:${r.message}`)
    .join("\n")}`;
  if (signature === lastProblemsSignature && $("problems").childElementCount > 0) return;
  lastProblemsSignature = signature;
  const box = $("problems");
  box.textContent = "";
  $("count").textContent = String(rows.length);
  if (rows.length === 0) {
    const p = document.createElement("div");
    p.className = "empty";
    p.textContent = diagnosticsAvailability(currentLanguageName, lspStatusText());
    box.appendChild(p);
    return;
  }
  if (visible.length === 0) {
    const p = document.createElement("div");
    p.className = "empty";
    p.textContent = "No diagnostics match this severity filter.";
    box.appendChild(p);
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const r of visible.slice(0, 300)) {
    const el = document.createElement("div");
    el.className = "row " + r.severity;
    const path = r.path ?? currentPath ?? suggestedName ?? "Working file";
    el.textContent =
      path +
      ":" +
      r.line +
      ":" +
      r.column +
      "  [" +
      r.source +
      "] " +
      r.message;
    el.title = `From line ${r.line}, column ${r.column} to line ${r.endLine}, column ${r.endColumn}`;
    el.addEventListener("click", () => {
      const jump = () => {
        view.dispatch({
          selection: {
            anchor: Math.min(r.from, view.state.doc.length),
            head: Math.min(r.to, view.state.doc.length),
          },
          scrollIntoView: true,
        });
        view.focus();
      };
      // Compiler diagnostics may point at another file in the project.
      const targetPath = r.path;
      if (targetPath && currentPath && targetPath !== currentPath) {
        void openAny(targetPath)
          .then(jump)
          .catch(() => say(`Could not open ${fileNameFromPath(targetPath)} for this diagnostic.`));
      } else {
        jump();
      }
    });
    fragment.appendChild(el);
  }
  // Insert once so the browser can lay out the list in a single pass.
  box.appendChild(fragment);
}

// Reuse the last outline while the document is unchanged, so typing in the
// outline filter does not re-parse the file on every key press.
function currentOutline() {
  const doc = view.state.doc;
  if (
    outlineCache &&
    outlineCache.doc === doc &&
    outlineCache.language === currentLanguageName &&
    outlineCache.complete
  ) {
    return outlineCache.result;
  }
  const result = collectOutline(view.state, currentLanguageName);
  outlineCache = { doc, language: currentLanguageName, complete: result.complete, result };
  return result;
}

function renderOutline() {
  const list = $("outline-list");
  list.textContent = "";
  const result = currentOutline();
  const status = $("outline-status");
  if (!result.supported) {
    status.textContent = `No symbol parser is configured for ${currentLanguageName || "Plain text"}.`;
    return;
  }
  status.textContent = result.complete
    ? `${result.symbols.length} symbols from the ${currentLanguageName} syntax parser.`
    : `Parser has not finished this document; showing ${result.symbols.length} available symbols.`;
  const query = ($("outline-search") as HTMLInputElement).value.trim().toLowerCase();
  const symbols = result.symbols.filter((symbol) => !query || symbol.name.toLowerCase().includes(query));
  if (symbols.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = query ? "No symbols match this filter." : "No symbols found.";
    list.appendChild(empty);
    return;
  }
  const kindIcons: Record<OutlineSymbol["kind"], string> = {
    class: "C",
    function: "ƒ",
    method: "ƒ",
    interface: "I",
    type: "T",
    variable: "v",
  };
  const fragment = document.createDocumentFragment();
  for (const symbol of symbols) {
    const row = document.createElement("button");
    row.className = "outline-row";
    row.type = "button";
    row.setAttribute("role", "treeitem");
    row.setAttribute("aria-level", String(symbol.depth + 1));
    row.style.paddingInlineStart = `${7 + symbol.depth * 14}px`;
    row.title = `${symbol.kind}: ${symbol.name}`;
    const icon = document.createElement("span");
    icon.className = "outline-kind";
    icon.textContent = kindIcons[symbol.kind];
    const name = document.createElement("span");
    name.className = "outline-name";
    name.textContent = symbol.name;
    row.append(icon, name);
    row.addEventListener("click", () => {
      view.dispatch({
        selection: { anchor: symbol.from, head: symbol.to },
        scrollIntoView: true,
      });
      view.focus();
    });
    fragment.appendChild(row);
  }
  list.appendChild(fragment);
}

function openGotoLine() {
  const dialog = $("goto-line-dialog") as HTMLDialogElement;
  const input = $("goto-line-input") as HTMLInputElement;
  input.value = String(view.state.doc.lineAt(view.state.selection.main.head).number);
  $("goto-line-status").textContent = "";
  if (!dialog.open) dialog.showModal();
  input.focus();
  input.select();
}

function renderSymbolPicker() {
  const results = $("symbol-results");
  const status = $("symbol-status");
  results.textContent = "";
  const query = ($("symbol-search") as HTMLInputElement).value.trim().toLocaleLowerCase();
  const matches = symbolPicker.filter((symbol) => symbol.name.toLocaleLowerCase().includes(query));
  symbolPickerIndex = Math.min(symbolPickerIndex, Math.max(0, matches.length - 1));
  status.textContent = symbolPickerMessage || `${matches.length} symbols${query ? " match" : ""}`;
  const fragment = document.createDocumentFragment();
  for (const [index, symbol] of matches.entries()) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = `workspace-result${index === symbolPickerIndex ? " active" : ""}`;
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", String(index === symbolPickerIndex));
    const name = document.createElement("span");
    name.className = "workspace-result-name";
    name.textContent = `${"  ".repeat(symbol.depth)}${symbol.name}`;
    const kind = document.createElement("span");
    kind.className = "workspace-result-path";
    kind.textContent = symbol.kind;
    row.append(name, kind);
    row.addEventListener("mouseenter", () => {
      symbolPickerIndex = index;
      [...results.children].forEach((item, itemIndex) => {
        item.classList.toggle("active", itemIndex === index);
        item.setAttribute("aria-selected", String(itemIndex === index));
      });
    });
    row.addEventListener("click", () => {
      view.dispatch({
        selection: { anchor: symbol.from, head: symbol.to },
        scrollIntoView: true,
      });
      ($("symbol-dialog") as HTMLDialogElement).close();
      view.focus();
    });
    fragment.appendChild(row);
  }
  results.appendChild(fragment);
  if (!matches.length) {
    const empty = document.createElement("div");
    empty.className = "workspace-dialog-status";
    empty.textContent = query ? "No symbols match this filter." : "No symbols found.";
    results.appendChild(empty);
  }
}

function scheduleSearchCount() {
  if (searchCountTimer) window.clearTimeout(searchCountTimer);
  searchCountTimer = window.setTimeout(() => {
    searchCountTimer = 0;
    whenIdle(() => {
      if (!searchPanelOpen(view.state)) return;
      const panel = view.dom.querySelector<HTMLElement>(".cm-search");
      if (!panel) return;
      let status = panel.querySelector<HTMLElement>(".talos-search-count");
      if (!status) {
        status = document.createElement("span");
        status.className = "talos-search-count";
        status.setAttribute("role", "status");
        panel.appendChild(status);
      }
      const query = getSearchQuery(view.state);
      if (!query.search) {
        status.textContent = "";
        return;
      }
      if (!query.valid) {
        status.textContent = "Invalid search expression";
        return;
      }
      let count = 0;
      const cursor = query.getCursor(view.state);
      let match = cursor.next();
      while (!match.done) {
        count++;
        if (count > 1000) break;
        match = cursor.next();
      }
      status.textContent = count > 1000 ? "1000+ matches" : `${count} match${count === 1 ? "" : "es"}`;
    }, 250);
  }, 150);
}

function openGotoSymbol() {
  const result = collectOutline(view.state, currentLanguageName);
  symbolPicker = result.symbols;
  symbolPickerIndex = 0;
  if (!result.supported) {
    symbolPickerMessage = `No symbol parser is configured for ${currentLanguageName || "Plain text"}.`;
  } else {
    symbolPickerMessage = result.complete
      ? `${symbolPicker.length} symbols from the ${currentLanguageName} parser.`
      : `Parser is incomplete; showing ${symbolPicker.length} available symbols.`;
  }
  ($("symbol-search") as HTMLInputElement).value = "";
  renderSymbolPicker();
  const dialog = $("symbol-dialog") as HTMLDialogElement;
  if (!dialog.open) dialog.showModal();
  $("symbol-search").focus();
}

function scheduleOutline() {
  if ($("outline-pane").classList.contains("hidden")) return;
  if (outlineTimer) window.clearTimeout(outlineTimer);
  outlineTimer = window.setTimeout(() => {
    outlineTimer = 0;
    // Parsing and rebuilding the outline can take a few milliseconds on large
    // files, so keep it out of the frame where typing stopped.
    whenIdle(renderOutline, 400);
  }, 300);
}

// The outline can contain thousands of rows, so filter typing is coalesced
// instead of rebuilding the list on every keystroke.
let outlineFilterTimer = 0;

function scheduleOutlineFilter() {
  if (outlineFilterTimer) window.clearTimeout(outlineFilterTimer);
  outlineFilterTimer = window.setTimeout(() => {
    outlineFilterTimer = 0;
    renderOutline();
  }, 80);
}

// The symbol picker rebuilds every row plus its listeners on each keystroke;
// coalesce those rebuilds the same way the outline does.
let symbolFilterTimer = 0;

function flushSymbolFilter() {
  if (symbolFilterTimer) window.clearTimeout(symbolFilterTimer);
  symbolFilterTimer = 0;
  renderSymbolPicker();
}

function scheduleSymbolFilter() {
  if (symbolFilterTimer) window.clearTimeout(symbolFilterTimer);
  symbolFilterTimer = window.setTimeout(flushSymbolFilter, 80);
}

function onDiagnostics(diags: readonly Diagnostic[], doc: Text) {
  const rows: Row[] = diags.map((diagnostic) => {
    const from = Math.min(diagnostic.from, doc.length);
    const to = Math.min(diagnostic.to, doc.length);
    const start = doc.lineAt(from);
    const end = doc.lineAt(to);
    return {
      from,
      to,
      line: start.number,
      column: from - start.from + 1,
      endLine: end.number,
      endColumn: to - end.from + 1,
      severity: diagnostic.severity,
      source: diagnostic.source ?? "Unknown source",
      message: diagnostic.message,
    };
  });
  rows.sort((a, b) => a.line - b.line);
  linterProblemRows = rows;
  problemRows = [...rows, ...runProblemRows];
  if (activeTab && activeTab.state.doc === doc) activeTab.problemRows = rows;
  // Rebuilding the problems list is only visible when the panel is open.
  if (!$("panel").classList.contains("hidden") && !$("problems").classList.contains("hidden")) {
    renderProblems();
  }
  renderMeter(
    measure(
      problemRows.map((x) => x.severity),
      doc.lines
    )
  );
  const errorRows = rows.filter((row) => row.severity === "error");
  if (errorRows.length) {
    const path = activeTab?.path ?? currentPath ?? breadcrumbPath ?? suggestedName ?? null;
    void errorChronicle.recordDiagnostics(errorRows.map((row) => ({
      path,
      source: row.source,
      message: row.message,
      line: row.line,
      column: row.column,
      excerpt: doc.line(Math.min(Math.max(row.line, 1), doc.lines)).text,
    })));
  }
}

// ---------- Panel + tabs ----------
type BottomTab = "problems" | "output" | "terminal" | "build" | "debug" | "impact";
const bottomViews: Record<BottomTab, string> = {
  problems: "problems",
  output: "output",
  terminal: "channel-terminal",
  build: "channel-build",
  debug: "channel-debug",
  impact: "channel-impact",
};

function showTab(tab: BottomTab, focus = false) {
  if (tab === "output" && sourceControlBusy) return;
  setWindowValue("talos.bottom-panel-tab", tab);
  for (const b of document.querySelectorAll<HTMLElement>("[data-tab]")) {
    const active = b.dataset.tab === tab;
    b.classList.toggle("active", active);
    if (b.getAttribute("role") === "tab") b.setAttribute("aria-selected", String(active));
  }
  for (const [name, id] of Object.entries(bottomViews)) {
    $(id).classList.toggle("hidden", name !== tab);
  }
  $("problems-toolbar").classList.toggle("hidden", tab !== "problems");
  if (tab === "problems" && !$("panel").classList.contains("hidden")) renderProblems();
  if (tab === "terminal" && !$("panel").classList.contains("hidden")) void ensureTerminal(focus);
}

function setPanelMaximized(maximized: boolean) {
  setWindowValue("talos.panel-maximized", String(maximized));
  const region = $("editor-region");
  region.classList.toggle("panel-maximized", maximized);
  const button = $("btn-panel-max") as HTMLButtonElement;
  const title = maximized ? "Restore panel" : "Maximize panel";
  button.setAttribute("aria-pressed", String(maximized));
  button.setAttribute("aria-label", title);
  button.title = title;
  button.textContent = maximized ? "Restore" : "Max";
  scheduleLayoutSync(maximized ? "panel-maximize" : "panel-restore");
  scheduleEditorMeasure();
}

function showPanel(show: boolean, persist = true) {
  if (show && sourceControlBusy) return;
  if (!show && $("editor-region").classList.contains("panel-maximized")) setPanelMaximized(false);
  $("panel").classList.toggle("hidden", !show);
  $("panel-splitter").classList.toggle("hidden", !show);
  if (show && !$("problems").classList.contains("hidden")) renderProblems();
  if (show && !$("channel-terminal").classList.contains("hidden")) void ensureTerminal(true);
  if (persist) setWindowValue("talos.panel-visible", String(show));
  scheduleLayoutSync(show ? "panel-open" : "panel-close");
  scheduleEditorMeasure();
}

let previewNonce = "";
let previewRefreshTimer = 0;

function previewConsoleRow(kind: string, text: string) {
  const log = $("preview-console");
  const row = document.createElement("div");
  row.className = `preview-console-row ${kind}`;
  const label = document.createElement("span");
  label.className = "preview-console-kind";
  label.textContent = kind;
  row.append(label, document.createTextNode(text.slice(0, 2_000)));
  log.appendChild(row);
  while (log.childElementCount > 200) log.firstElementChild?.remove();
  log.scrollTop = log.scrollHeight;
}

function clearPreviewConsole() {
  $("preview-console").replaceChildren();
}

function injectPreviewBridge(source: string): string {
  const nonce = JSON.stringify(previewNonce);
  const bridge = `<script>(function(){var channel="talos-preview";var nonce=${nonce};function normalize(value){try{if(typeof value==="string")return value;if(typeof value==="undefined")return "undefined";if(typeof value==="function")return "[function]";return JSON.stringify(value);}catch(error){return String(value);}}function send(kind,args){try{parent.postMessage({channel:channel,nonce:nonce,kind:kind,args:args},"*");}catch(error){}}["log","info","warn","error"].forEach(function(kind){var original=console[kind];console[kind]=function(){send(kind,Array.prototype.map.call(arguments,normalize));return original.apply(console,arguments);};});window.addEventListener("error",function(event){send("error",[(event.message||"Script error")+" ("+(event.filename||"inline")+":"+(event.lineno||0)+":"+(event.colno||0)+")"]);});window.addEventListener("unhandledrejection",function(event){send("error",["Unhandled promise rejection: "+normalize(event.reason)]);});})();</script>`;
  const head = /<head(?:\s[^>]*)?>/i.exec(source);
  if (head) {
    const index = head.index + head[0].length;
    return `${source.slice(0, index)}${bridge}${source.slice(index)}`;
  }
  const doctype = /^\s*<!doctype[^>]*>/i.exec(source);
  if (doctype) {
    const index = doctype.index + doctype[0].length;
    return `${source.slice(0, index)}${bridge}${source.slice(index)}`;
  }
  return `${bridge}${source}`;
}

function applyPreviewViewport() {
  const value = ($("preview-viewport") as HTMLSelectElement).value;
  const frame = $("html-preview-frame") as HTMLIFrameElement;
  if (value === "fit") frame.style.removeProperty("--preview-width");
  else frame.style.setProperty("--preview-width", `${Number(value)}px`);
  setWindowValue("talos.preview-viewport", value);
}

function refreshHtmlPreview() {
  if ($("html-preview").classList.contains("hidden")) return;
  previewNonce = typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  clearPreviewConsole();
  const frame = $("html-preview-frame") as HTMLIFrameElement;
  const isMarkdown = /\.md$/i.test(currentPath ?? suggestedName ?? "");
  frame.srcdoc = injectPreviewBridge(
    isMarkdown ? markdownPreviewDocument(view.state.doc.toString()) : view.state.doc.toString(),
  );
}

function scheduleHtmlPreviewRefresh() {
  if ($("html-preview").classList.contains("hidden")) return;
  window.clearTimeout(previewRefreshTimer);
  previewRefreshTimer = window.setTimeout(() => {
    previewRefreshTimer = 0;
    refreshHtmlPreview();
  }, 250);
}

function onPreviewMessage(event: MessageEvent) {
  const frame = $("html-preview-frame") as HTMLIFrameElement;
  if (event.source !== frame.contentWindow || $("html-preview").classList.contains("hidden")) return;
  const data = event.data as {
    channel?: unknown;
    nonce?: unknown;
    kind?: unknown;
    args?: unknown;
  } | null;
  if (!data || data.channel !== "talos-preview" || data.nonce !== previewNonce || typeof data.kind !== "string") return;
  if (!Array.isArray(data.args)) return;
  const kind = data.kind === "error" ? "error" : data.kind === "warn" ? "warn" : "log";
  const text = data.args.map((value) => typeof value === "string" ? value : String(value)).join(" ");
  previewConsoleRow(kind, text);
}

function initPreviewControls() {
  const select = $("preview-viewport") as HTMLSelectElement;
  const saved = getWindowValue("talos.preview-viewport");
  if (saved && Array.from(select.options, (option) => option.value).includes(saved)) select.value = saved;
  select.addEventListener("change", applyPreviewViewport);
  applyPreviewViewport();
  $("preview-reload").addEventListener("click", refreshHtmlPreview);
  $("preview-console-toggle").addEventListener("click", () => {
    const log = $("preview-console");
    const hidden = log.classList.toggle("hidden");
    const button = $("preview-console-toggle") as HTMLButtonElement;
    button.setAttribute("aria-pressed", String(!hidden));
    button.textContent = hidden ? "Console" : "Hide console";
  });
  window.addEventListener("message", onPreviewMessage);
}

function previewHtml() {
  toggleOutline(false);
  const preview = $("html-preview");
  preview.classList.remove("hidden");
  $("main").dataset.activeSidePane = preview.id;
  syncSidePane();
  scheduleEditorMeasure();
  refreshHtmlPreview();
}

function closeHtmlPreview() {
  window.clearTimeout(previewRefreshTimer);
  previewRefreshTimer = 0;
  clearPreviewConsole();
  ($("html-preview-frame") as HTMLIFrameElement).srcdoc = "";
  $("html-preview").classList.add("hidden");
  syncSidePane();
  scheduleEditorMeasure();
}

function togglePanel() {
  showPanel($("panel").classList.contains("hidden"));
}

function sidePaneSizeKey(id: string): string {
  if (id === "panel") return "talos.panel-size";
  if (id === "pdf-pane") return "talos.pdf-pane-size";
  if (id === "html-preview") return "talos.html-preview-size";
  if (id === "opencode-pane") return "talos.opencode-pane-size";
  return "talos.side-pane-size";
}

function syncSidePane() {
  const pane = preferredSidePane();
  const open = pane !== null;
  $("main").classList.toggle("side-pane-open", open);
  $("side-splitter").classList.toggle("hidden", !open);
  if (!pane) return;
  const axis = sidePaneAxis();
  const bounds = $("main").getBoundingClientRect();
  const containerSize = axis === "x" ? bounds.width : bounds.height;
  const sizeKey = sidePaneSizeKey(pane.id);
  const storedSize = Number(getWindowValue(sizeKey));
  const inlineSize = Number.parseFloat(pane.style.flexBasis);
  const measuredSize = pane.getBoundingClientRect()[axis === "x" ? "width" : "height"];
  const preferredSize = Number.isFinite(inlineSize) && inlineSize > 0
    ? inlineSize
    : Number.isFinite(storedSize) && storedSize > 0
      ? storedSize
      : measuredSize;
  const min = clampSidePaneSize(0, containerSize, activeLayoutMode, axis);
  const max = clampSidePaneSize(Number.MAX_SAFE_INTEGER, containerSize, activeLayoutMode, axis);
  // Clamp only the applied size. The stored preference is kept so a larger
  // window can restore the user's preferred pane size later.
  const size = clampSidePaneSize(preferredSize, containerSize, activeLayoutMode, axis);
  if (Number.isFinite(preferredSize) && preferredSize > 0) pane.style.flexBasis = `${size}px`;
  const axisSize = pane.getBoundingClientRect()[axis === "x" ? "width" : "height"];
  $("side-splitter").setAttribute("aria-valuemin", String(min));
  $("side-splitter").setAttribute("aria-valuemax", String(max));
  $("side-splitter").setAttribute("aria-valuenow", String(Math.round(axisSize)));
  $("side-splitter").setAttribute("aria-orientation", axis === "x" ? "vertical" : "horizontal");
}

function toggleOutline(force?: boolean) {
  const pane = $("outline-pane");
  const shouldOpen = force ?? pane.classList.contains("hidden");
  if (shouldOpen) {
    closeHtmlPreview();
    if (!$("pdf-pane").classList.contains("hidden")) ($("pdf-close") as HTMLButtonElement).click();
  }
  pane.classList.toggle("hidden", !shouldOpen);
  if (shouldOpen) $("main").dataset.activeSidePane = pane.id;
  $("btn-outline").classList.toggle("active", shouldOpen);
  setWindowValue("talos.outline-visible", String(shouldOpen));
  syncSidePane();
  scheduleEditorMeasure();
  if (shouldOpen) renderOutline();
}

// ---------- Test Explorer ----------
interface TestSectionState {
  ecosystem: string;
  files: DiscoveredFile[];
  error?: string;
}

const testSections: TestSectionState[] = [];
const testStatuses = new Map<string, "pass" | "fail" | "run">();
let testDiscovering = false;
let testRunning = false;

function setTestStatus(text: string): void {
  $("test-status").textContent = text;
}

// ---------- Launch configurations ----------
// Named saved Run/Debug settings (args, env, working directory). The
// header selector applies one: its args fill the Args field, and its
// env/cwd flow into single-file runs, project commands, test runs and
// debugger launches. Editing Args manually detaches the configuration.
let launchConfigs: LaunchConfig[] = [];
let activeLaunchConfigId: string | null = null;
let launchConfigEditingId: string | null = null;

function persistLaunchConfigs(): void {
  setWindowValue("talos.launch-configs", JSON.stringify(launchConfigs));
  setWindowValue("talos.launch-config-active", activeLaunchConfigId ?? "");
}

function activeLaunchConfig(): LaunchConfig | null {
  return launchConfigs.find((config) => config.id === activeLaunchConfigId) ?? null;
}

function launchEnv(): Record<string, string> | null {
  const env = activeLaunchConfig()?.env;
  return env && Object.keys(env).length ? env : null;
}

function launchCwd(workspaceRoot?: string | null): string | null {
  return resolveLaunchCwd(
    workspaceRoot ?? getWindowValue("talos.workspace-root"),
    activeLaunchConfig()?.cwd ?? "",
  );
}

function refreshLaunchConfigSelect(): void {
  const select = $("launch-config") as HTMLSelectElement | null;
  if (!select) return;
  select.replaceChildren();
  const fallback = new Option("Default", "");
  select.appendChild(fallback);
  for (const config of launchConfigs) {
    select.appendChild(new Option(config.name.length > 28 ? `${config.name.slice(0, 27)}…` : config.name, config.id));
  }
  select.appendChild(new Option("+ New configuration…", "__new__"));
  select.value = activeLaunchConfigId && launchConfigs.some((c) => c.id === activeLaunchConfigId)
    ? activeLaunchConfigId
    : "";
}

function applyLaunchConfig(config: LaunchConfig | null, announce = true): void {
  activeLaunchConfigId = config?.id ?? null;
  persistLaunchConfigs();
  refreshLaunchConfigSelect();
  if (config) {
    const input = $("run-args") as HTMLInputElement;
    input.value = config.args;
    setWindowValue("talos.run-args", config.args);
    if (announce) {
      const bits = [
        config.args ? `args “${config.args}”` : "no extra args",
        Object.keys(config.env).length ? `${Object.keys(config.env).length} env var(s)` : "no env vars",
        config.cwd ? `cwd ${config.cwd}` : "workspace cwd",
      ];
      say(`Launch configuration "${config.name}" active (${bits.join(", ")}).`);
    }
  } else if (announce) {
    say("Default launch settings (Args field applies).");
  }
}

function openLaunchConfigDialog(config: LaunchConfig | null): void {
  const dialog = $("launch-config-dialog") as HTMLDialogElement;
  launchConfigEditingId = config?.id ?? null;
  ($("lc-name") as HTMLInputElement).value = config?.name ?? "";
  ($("lc-args") as HTMLInputElement).value = config?.args ?? "";
  ($("lc-env") as HTMLTextAreaElement).value = config ? formatLaunchEnv(config.env) : "";
  ($("lc-cwd") as HTMLInputElement).value = config?.cwd ?? "";
  ($("lc-delete") as HTMLButtonElement).disabled = !config;
  $("launch-config-dialog-title").textContent = config ? `Edit “${config.name}”` : "New launch configuration";
  if (!dialog.open) dialog.showModal();
  ($("lc-name") as HTMLInputElement).focus();
}

function saveLaunchConfigFromDialog(): void {
  const name = ($("lc-name") as HTMLInputElement).value;
  const nameError = validateLaunchConfigName(name, launchConfigs, launchConfigEditingId ?? undefined);
  if (nameError) {
    say(nameError);
    return;
  }
  const { env, invalid } = parseLaunchEnv(($("lc-env") as HTMLTextAreaElement).value);
  if (invalid.length) {
    say(`Invalid environment line(s): ${invalid.join("; ")} (expected KEY=VALUE).`);
    return;
  }
  const args = ($("lc-args") as HTMLInputElement).value.trim();
  if (args.length > 4096 || args.includes("\0")) {
    say("Launch arguments are too long or contain invalid characters.");
    return;
  }
  const cwd = ($("lc-cwd") as HTMLInputElement).value.trim();
  const saved: LaunchConfig = {
    id: launchConfigEditingId ?? `lc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: name.trim(),
    args,
    env,
    cwd,
  };
  if (launchConfigEditingId) {
    launchConfigs = launchConfigs.map((config) => (config.id === saved.id ? saved : config));
  } else {
    launchConfigs = [...launchConfigs, saved];
  }
  ($("launch-config-dialog") as HTMLDialogElement).close();
  applyLaunchConfig(saved);
}

function deleteActiveLaunchConfig(): void {
  const config = activeLaunchConfig();
  if (!config) {
    say("No launch configuration is active.");
    return;
  }
  launchConfigs = launchConfigs.filter((entry) => entry.id !== config.id);
  applyLaunchConfig(null, false);
  say(`Launch configuration "${config.name}" deleted.`);
}

async function runProjectCapture(
  program: string,
  args: string[],
  root: string,
): Promise<{ stdout: string; stderr: string; code: number }> {
  return invoke("run_project_command", { root, program, args, env: launchEnv(), cwd: launchCwd(root) });
}

async function discoverTests(): Promise<void> {
  const root = getWindowValue("talos.workspace-root");
  if (!root) {
    testSections.length = 0;
    renderTestTree("Open a project folder to discover its tests.");
    return;
  }
  if (testDiscovering) return;
  testDiscovering = true;
  renderTestTree("Discovering tests…");
  const sections: TestSectionState[] = [];
  let topNames = new Set<string>();
  try {
    const listing = await invoke<{ entries: Array<{ name: string }> }>("list_project_directory", {
      root, path: root, exclusions: [], showHidden: false, showIgnored: true,
    });
    topNames = new Set(listing.entries.map((entry) => entry.name));
  } catch {
    // Per-ecosystem attempts below still surface their own errors.
  }
  const hasPython = topNames.has("pyproject.toml") || topNames.has("pytest.ini")
    || topNames.has("setup.cfg") || topNames.has("tox.ini")
    || [...topNames].some((name) => name.endsWith(".py"));
  if (hasPython) {
    try {
      const result = await runProjectCapture("python3", ["-m", "pytest", "--collect-only", "-q"], root);
      if (result.code === 0) {
        sections.push({ ecosystem: "pytest", files: parsePytestCollect(result.stdout) });
      } else {
        const detail = `${result.stdout}\n${result.stderr}`;
        sections.push({
          ecosystem: "pytest", files: [],
          error: detail.includes("No module named pytest")
            ? "pytest is not installed — install it with: pip install pytest"
            : "pytest collection failed. Run it manually to see why.",
        });
      }
    } catch (error) {
      sections.push({ ecosystem: "pytest", files: [], error: String(error) });
    }
  }
  if (topNames.has("Cargo.toml")) {
    try {
      const result = await runProjectCapture("cargo", ["test", "--", "--list"], root);
      if (result.code === 0) {
        sections.push({ ecosystem: "cargo", files: parseCargoList(result.stdout) });
      } else {
        sections.push({ ecosystem: "cargo", files: [], error: "cargo test --list failed. Run cargo test manually to see why." });
      }
    } catch (error) {
      sections.push({ ecosystem: "cargo", files: [], error: String(error) });
    }
  }
  if (topNames.has("go.mod")) {
    try {
      const result = await runProjectCapture("go", ["test", "-list", ".*", "./..."], root);
      if (result.code === 0) {
        sections.push({ ecosystem: "go", files: parseGoList(result.stdout) });
      } else {
        sections.push({ ecosystem: "go", files: [], error: "Go test listing failed — is the Go toolchain installed?" });
      }
    } catch (error) {
      sections.push({ ecosystem: "go", files: [], error: String(error) });
    }
  }
  if (topNames.has("package.json")) {
    let jestPresent = false;
    try {
      const parsed = JSON.parse(await invoke<string>("read_file", { path: `${root}/package.json` })) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      jestPresent = Boolean(
        parsed.dependencies?.jest || parsed.devDependencies?.jest
        || parsed.dependencies?.["@jest/core"] || parsed.devDependencies?.["@jest/core"],
      );
    } catch {
      // package.json unreadable: skip Jest silently.
    }
    if (jestPresent) {
      try {
        const result = await runProjectCapture("npm", ["exec", "--", "jest", "--listTests"], root);
        if (result.code === 0) {
          sections.push({ ecosystem: "jest", files: parseJestList(result.stdout, root) });
        } else {
          sections.push({ ecosystem: "jest", files: [], error: "Jest could not list tests." });
        }
      } catch (error) {
        sections.push({ ecosystem: "jest", files: [], error: String(error) });
      }
    }
  }
  testSections.length = 0;
  testSections.push(...sections);
  testDiscovering = false;
  const count = sections.reduce(
    (total, section) => total + section.files.reduce((sum, file) => sum + file.tests.length, 0),
    0,
  );
  renderTestTree(count
    ? `${count} test${count === 1 ? "" : "s"} discovered — click one to run it.`
    : "No tests discovered in this workspace yet.");
}

function renderTestTree(statusText?: string): void {
  const list = $("test-list");
  list.replaceChildren();
  if (statusText) setTestStatus(statusText);
  if (!testSections.length) {
    if (!statusText) setTestStatus("No test discovery has run yet.");
    return;
  }
  const badgeFor = (id: string): { glyph: string; cls: string } => {
    const status = testStatuses.get(id);
    if (status === "pass") return { glyph: "✓", cls: "pass" };
    if (status === "fail") return { glyph: "✗", cls: "fail" };
    if (status === "run") return { glyph: "◌", cls: "run" };
    return { glyph: "○", cls: "" };
  };
  for (const section of testSections) {
    const heading = document.createElement("div");
    heading.className = "test-ecosystem";
    heading.textContent = section.ecosystem;
    list.appendChild(heading);
    if (section.error) {
      const errorEl = document.createElement("div");
      errorEl.className = "test-error";
      errorEl.textContent = section.error;
      list.appendChild(errorEl);
    }
    for (const file of section.files) {
      const header = document.createElement("button");
      header.type = "button";
      header.className = "test-file-header";
      header.title = file.runAll ? `${file.file} — click to run all tests in this file` : file.file;
      const fileLabel = document.createElement("span");
      fileLabel.textContent = file.file;
      const count = document.createElement("span");
      count.className = "test-count";
      count.textContent = String(file.tests.length);
      header.append(fileLabel, count);
      header.addEventListener("click", () => {
        if (file.runAll) void runDiscoveredFile(file);
        else setTestStatus(`${file.file}: run individual tests below (this runner has no per-file mode).`);
      });
      list.appendChild(header);
      for (const test of file.tests) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "test-row";
        row.title = `${test.id} — click to run`;
        const badge = badgeFor(test.id);
        const badgeEl = document.createElement("span");
        badgeEl.className = `test-badge ${badge.cls}`.trim();
        badgeEl.textContent = badge.glyph;
        const label = document.createElement("span");
        label.textContent = test.label;
        row.append(badgeEl, label);
        row.addEventListener("click", () => void runDiscoveredTest(file, test));
        list.appendChild(row);
      }
    }
  }
}

async function executeTestRun(
  label: string,
  spec: { program: string; args: string[] },
  mark: (outcome: "pass" | "fail") => void,
): Promise<void> {
  const root = getWindowValue("talos.workspace-root");
  if (!root) return;
  showPanel(true);
  showTab("build");
  appendBuild(`▶ ${label}\n`, "dim");
  try {
    const result = await runProjectCapture(spec.program, spec.args, root);
    const pass = result.code === 0;
    if (result.stdout) appendBuild(result.stdout);
    if (result.stderr) appendBuild(result.stderr, "err");
    appendBuild(`— ${pass ? "passed" : "failed"}: ${label} (exit ${result.code})\n`, pass ? "ok" : "err");
    mark(pass ? "pass" : "fail");
    setTestStatus(`${label}: ${pass ? "passed" : "FAILED"}.`);
  } catch (error) {
    appendBuild(`Could not run test: ${String(error)}\n`, "err");
    mark("fail");
    setTestStatus(`Could not run ${label}.`);
  }
  renderTestTree();
}

async function runDiscoveredTest(file: DiscoveredFile, test: DiscoveredTest): Promise<void> {
  if (testRunning) return;
  testRunning = true;
  testStatuses.set(test.id, "run");
  renderTestTree();
  try {
    await executeTestRun(test.id, test.run, (outcome) => testStatuses.set(test.id, outcome));
  } finally {
    testRunning = false;
  }
  void file;
}

async function runDiscoveredFile(file: DiscoveredFile): Promise<void> {
  if (testRunning || !file.runAll) return;
  const root = getWindowValue("talos.workspace-root");
  if (!root) return;
  testRunning = true;
  for (const test of file.tests) testStatuses.set(test.id, "run");
  renderTestTree();
  showPanel(true);
  showTab("build");
  appendBuild(`▶ ${file.file} (${file.tests.length} tests)\n`, "dim");
  try {
    const result = await runProjectCapture(file.runAll.program, file.runAll.args, root);
    if (result.stdout) appendBuild(result.stdout);
    if (result.stderr) appendBuild(result.stderr, "err");
    const outcomes = parseTestOutcomes(file.ecosystem, `${result.stdout}\n${result.stderr}`);
    for (const test of file.tests) {
      testStatuses.set(test.id, outcomes.get(test.id) ?? (result.code === 0 ? "pass" : "fail"));
    }
    appendBuild(`— ${file.file}: exit ${result.code}\n`, result.code === 0 ? "ok" : "err");
    setTestStatus(result.code === 0
      ? `${file.file}: all ${file.tests.length} passed.`
      : `${file.file}: failures — see Build output.`);
  } catch (error) {
    for (const test of file.tests) testStatuses.set(test.id, "fail");
    appendBuild(`Could not run ${file.file}: ${String(error)}\n`, "err");
    setTestStatus(`Could not run ${file.file}.`);
  } finally {
    testRunning = false;
    renderTestTree();
  }
}

async function runAllDiscoveredTests(): Promise<void> {
  if (testRunning) return;
  testRunning = true;
  let ran = 0;
  try {
    for (const section of testSections) {
      for (const file of section.files) {
        if (file.runAll) {
          for (const test of file.tests) testStatuses.set(test.id, "run");
          renderTestTree();
          const root = getWindowValue("talos.workspace-root");
          if (!root) break;
          showPanel(true);
          showTab("build");
          appendBuild(`▶ ${file.file} (${file.tests.length} tests)\n`, "dim");
          try {
            const result = await runProjectCapture(file.runAll.program, file.runAll.args, root);
            if (result.stdout) appendBuild(result.stdout);
            if (result.stderr) appendBuild(result.stderr, "err");
            const outcomes = parseTestOutcomes(file.ecosystem, `${result.stdout}\n${result.stderr}`);
            for (const test of file.tests) {
              testStatuses.set(test.id, outcomes.get(test.id) ?? (result.code === 0 ? "pass" : "fail"));
            }
            appendBuild(`— ${file.file}: exit ${result.code}\n`, result.code === 0 ? "ok" : "err");
          } catch (error) {
            for (const test of file.tests) testStatuses.set(test.id, "fail");
            appendBuild(`Could not run ${file.file}: ${String(error)}\n`, "err");
          }
          ran += file.tests.length;
          renderTestTree();
        } else {
          for (const test of file.tests) {
            testStatuses.set(test.id, "run");
            renderTestTree();
            await executeTestRun(test.id, test.run, (outcome) => testStatuses.set(test.id, outcome));
            ran += 1;
            renderTestTree();
          }
        }
      }
    }
  } finally {
    testRunning = false;
  }
  const failed = [...testStatuses.values()].filter((status) => status === "fail").length;
  setTestStatus(failed ? `Finished: ${failed} failing test${failed === 1 ? "" : "s"}.` : `Finished: all ${ran} tests passed.`);
}

function toggleTestPane(force?: boolean): void {
  const pane = $("test-pane");
  const shouldOpen = force ?? pane.classList.contains("hidden");
  pane.classList.toggle("hidden", !shouldOpen);
  if (shouldOpen) {
    $("main").dataset.activeSidePane = pane.id;
    setActiveNav("tests");
    syncSidePane();
    if (!testSections.length && !testDiscovering) void discoverTests();
  } else {
    if ($("main").dataset.activeSidePane === pane.id) delete $("main").dataset.activeSidePane;
    setActiveNav("explorer");
    syncSidePane();
  }
  scheduleEditorMeasure();
}

type OpenCodePaneModule = typeof import("./opencode-pane");
let openCodePaneModule: OpenCodePaneModule | null = null;

/**
 * Right auxiliary pane embedding OpenCode's own web interface (served by
 * a backend-managed local `opencode serve`), so the editor keeps full
 * width and the assistant gets a small, readable chat column.
 */
async function toggleOpenCodePane(force?: boolean): Promise<void> {
  const pane = $("opencode-pane");
  const shouldOpen = force ?? pane.classList.contains("hidden");
  pane.classList.toggle("hidden", !shouldOpen);
  if (shouldOpen) {
    $("main").dataset.activeSidePane = pane.id;
    setActiveNav("opencode");
    syncSidePane();
    scheduleEditorMeasure();
    openCodePaneModule ??= await import("./opencode-pane");
    await openCodePaneModule.openOpenCodePane({
      cwd: getWindowValue("talos.workspace-root"),
      reportError: (error) => say(`OpenCode: ${String(error)}`),
    });
  } else {
    if ($("main").dataset.activeSidePane === pane.id) delete $("main").dataset.activeSidePane;
    setActiveNav("explorer");
    syncSidePane();
    scheduleEditorMeasure();
  }
}

/**
 * Split editor: a second CodeMirror view beside the primary one, showing
 * a different tab. It deliberately runs a reduced extension set (no LSP,
 * lint, or primary chrome plumbing) and syncs only its own tab's state
 * and dirty flag; everything else (save, run, diagnostics) stays with
 * the primary view. If the user activates the split tab in the primary
 * view, the two sides swap tabs instead of mirroring one state.
 */
function createSplitState(tab: EditorTab): EditorState {
  return EditorState.create({
    doc: tab.state.doc,
    selection: tab.state.selection,
    extensions: [
      editorSetup,
      themeCompartment.of(themeCompartment.get(tab.state) ?? oneDark),
      wrapCompartment.of(wordWrap ? EditorView.lineWrapping : []),
      langCompartment.of(langCompartment.get(tab.state) ?? []),
      EditorView.updateListener.of((u) => {
        if (!splitTab) return;
        splitTab.state = u.state;
        if (u.docChanged) {
          const nextDirty = tabIsDirty(splitTab, u.state.doc);
          if (nextDirty !== splitTab.dirty) {
            splitTab.dirty = nextDirty;
            syncActiveTabDirty();
            renderDocumentTabs();
          }
          scheduleEditorSessionSave();
        }
      }),
    ],
  });
}

function syncSplitTabOptions(): void {
  const host = $("editor-secondary");
  if (host.classList.contains("hidden")) return;
  // Repair a stale split tab (closed underneath us) before rendering.
  if (splitTab && !editorTabs.includes(splitTab)) {
    splitTab = editorTabs.find((tab) => tab !== activeTab) ?? null;
    if (!splitTab) {
      closeSplitEditor();
      return;
    }
    splitView?.setState(createSplitState(splitTab));
  }
  const select = $("editor-secondary-tab") as HTMLSelectElement;
  const current = splitTab ? String(splitTab.id) : select.value;
  select.textContent = "";
  for (const tab of editorTabs) {
    const option = document.createElement("option");
    option.value = String(tab.id);
    const name = fileNameFromPath(tab.path ?? tab.suggestedName ?? "Working file");
    option.textContent = tab.dirty ? `${name} ●` : name;
    select.appendChild(option);
  }
  if (current) select.value = current;
}

function closeSplitEditor(): void {
  const host = $("editor-secondary");
  if (splitView) {
    if (splitTab) splitTab.state = splitView.state;
    splitView.destroy();
    splitView = null;
  }
  splitTab = null;
  host.classList.add("hidden");
  $("editor-splitter").classList.add("hidden");
  if ($("main").dataset.activeSidePane === "editor-secondary") {
    delete $("main").dataset.activeSidePane;
  }
  scheduleEditorMeasure();
  view.focus();
}

async function toggleSplitEditor(force?: boolean): Promise<void> {
  const host = $("editor-secondary");
  const shouldOpen = force ?? host.classList.contains("hidden");
  if (!shouldOpen) {
    closeSplitEditor();
    return;
  }
  if (!splitView) {
    splitView = new EditorView({ parent: $("editor-secondary-body") });
  }
  let candidate = editorTabs.find((tab) => tab !== activeTab) ?? null;
  if (!candidate) {
    const previous = activeTab;
    showNewUntitledTab();
    candidate = previous && editorTabs.includes(previous) ? previous : editorTabs[0] ?? null;
  }
  if (!candidate) return;
  splitTab = candidate;
  host.classList.remove("hidden");
  $("editor-splitter").classList.remove("hidden");
  const stored = Number(getWindowValue("talos.split-size"));
  if (Number.isFinite(stored) && stored > 0) host.style.flexBasis = `${stored}px`;
  syncSplitTabOptions();
  splitView.setState(createSplitState(candidate));
  scheduleEditorMeasure();
  requestAnimationFrame(() => {
    splitView?.requestMeasure();
    splitView?.focus();
  });
}

async function renderWelcomeRecents(): Promise<void> {
  const host = $("welcome-recents");
  host.textContent = "";
  try {
    const items = await invoke<Array<{ name?: string; path?: string }>>("list_recent_workspaces");
    for (const item of items.slice(0, 5)) {
      if (!item.path) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "welcome-recent";
      const label = document.createElement("span");
      label.textContent = item.name ?? item.path;
      const path = document.createElement("span");
      path.className = "muted";
      path.textContent = item.path;
      button.append(label, path);
      const targetPath = item.path;
      button.addEventListener("click", () => openWorkspace(targetPath));
      host.appendChild(button);
    }
  } catch {
    // Recent projects are best-effort garnish on the start screen.
  }
}

const WELCOME_DOC = Text.of(WELCOME_TEXT.split("\n"));
let welcomeRecentsAt = 0;

function syncWelcomeOverlay(): void {
  const overlay = $("welcome-overlay");
  const doc = view.state.doc;
  // Length first: this runs on every keystroke, so never stringify the
  // document just to compare against the (tiny) welcome text.
  const shapeMatches = doc.length === 0
    || (doc.length === WELCOME_TEXT.length && doc.eq(WELCOME_DOC));
  const show = Boolean(
    activeTab && !activeTab.path && shapeMatches && !documentIsDirty(doc),
  );
  overlay.classList.toggle("hidden", !show);
  if (show && Date.now() - welcomeRecentsAt > 30_000) {
    welcomeRecentsAt = Date.now();
    void renderWelcomeRecents();
  }
}

function installSplitResizer(): void {
  const handle = $("editor-splitter");
  const host = $("editor-secondary");
  const main = $("main");
  let drag: { x: number; width: number } | null = null;
  const applySize = (size: number, persist: boolean) => {
    const bounds = main.getBoundingClientRect();
    const min = 280;
    const max = Math.max(min + 80, bounds.width - 360);
    const next = Math.round(Math.max(min, Math.min(max, size)));
    host.style.flexBasis = `${next}px`;
    handle.setAttribute("aria-valuenow", String(next));
    if (persist) setWindowValue("talos.split-size", String(next));
    scheduleEditorMeasure();
  };
  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    drag = { x: event.clientX, width: host.getBoundingClientRect().width };
    handle.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  handle.addEventListener("pointermove", (event) => {
    if (drag) applySize(drag.width - (event.clientX - drag.x), true);
  });
  const endDrag = (event: PointerEvent) => {
    if (!drag) return;
    drag = null;
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
  };
  handle.addEventListener("pointerup", endDrag);
  handle.addEventListener("pointercancel", endDrag);
  handle.addEventListener("keydown", (event) => {
    const delta = event.key === "ArrowLeft" ? 16 : event.key === "ArrowRight" ? -16 : 0;
    if (!delta) return;
    event.preventDefault();
    applySize(host.getBoundingClientRect().width + delta, true);
  });
}

function installResizeHandle(
  handle: HTMLElement,
  getTarget: () => HTMLElement | null,
  axis: "x" | "y"
) {
  const readSize = (target: HTMLElement, dimension: "x" | "y") =>
    dimension === "x" ? target.getBoundingClientRect().width : target.getBoundingClientRect().height;

  const resizeTo = (target: HTMLElement, size: number, dimension: "x" | "y") => {
    const bounds = target.parentElement?.getBoundingClientRect();
    const sidePane = handle.id === "side-splitter";
    const containerSize = dimension === "x"
      ? bounds?.width ?? window.innerWidth
      : bounds?.height ?? window.innerHeight;
    const min = sidePane
      ? clampSidePaneSize(0, containerSize, activeLayoutMode, dimension)
      : clampPanelSize(0, currentAppSize().height, chromeHeightExcludingPanel(), activeLayoutMode);
    const max = sidePane
      ? clampSidePaneSize(Number.MAX_SAFE_INTEGER, containerSize, activeLayoutMode, dimension)
      : clampPanelSize(Number.MAX_SAFE_INTEGER, currentAppSize().height, chromeHeightExcludingPanel(), activeLayoutMode);
    const next = sidePane
      ? clampSidePaneSize(size, containerSize, activeLayoutMode, dimension)
      : clampPanelSize(size, currentAppSize().height, chromeHeightExcludingPanel(), activeLayoutMode);
    const requested = Math.max(1, Math.min(4096, Math.round(size)));
    target.style.flexBasis = `${next}px`;
    if (sidePane) document.dispatchEvent(new Event("talos:side-pane-resize"));
    else document.dispatchEvent(new Event("talos:panel-resize"));
    handle.setAttribute("aria-valuemin", String(min));
    handle.setAttribute("aria-valuemax", String(max));
    handle.setAttribute("aria-valuenow", String(next));
    handle.setAttribute("aria-orientation", dimension === "x" ? "vertical" : "horizontal");
    // Store the requested size, not the clamped size, so shrinking a window
    // temporarily does not destroy the user's preferred pane dimensions.
    setWindowValue(sidePaneSizeKey(target.id), String(requested));
    scheduleEditorMeasure();
  };

  const targetId = getTarget()?.id;
  const storedSize = targetId ? getWindowValue(sidePaneSizeKey(targetId)) : null;
  const initialTarget = getTarget();
  if (initialTarget && storedSize) {
    const size = Number(storedSize);
    if (Number.isFinite(size) && size > 0) initialTarget.style.flexBasis = `${size}px`;
  }

  handle.addEventListener("pointerdown", (event: PointerEvent) => {
    const target = getTarget();
    if (!target || event.button !== 0) return;
    event.preventDefault();
    const mobile = axis === "x" && window.matchMedia("(max-width: 700px)").matches;
    const coordinate = mobile ? event.clientY : axis === "x" ? event.clientX : event.clientY;
    const actualAxis = mobile ? "y" : axis;
    const startSize = readSize(target, actualAxis);
    const startCoordinate = coordinate;
    handle.setPointerCapture(event.pointerId);
    const move = (nextEvent: PointerEvent) => {
      const current = actualAxis === "x" ? nextEvent.clientX : nextEvent.clientY;
      resizeTo(target, startSize + startCoordinate - current, actualAxis);
    };
    const finish = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", finish);
      handle.removeEventListener("pointercancel", finish);
      scheduleLayoutSync("resize-end");
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", finish, { once: true });
    handle.addEventListener("pointercancel", finish, { once: true });
  });

  handle.addEventListener("keydown", (event: KeyboardEvent) => {
    const target = getTarget();
    if (!target) return;
    const mobile = axis === "x" && window.matchMedia("(max-width: 700px)").matches;
    const dimension = mobile ? "y" : axis;
    const horizontal = dimension === "x";
    const increase = horizontal ? event.key === "ArrowLeft" : event.key === "ArrowUp";
    const decrease = horizontal ? event.key === "ArrowRight" : event.key === "ArrowDown";
    if (!increase && !decrease) return;
    event.preventDefault();
    const step = event.shiftKey ? 80 : 20;
    resizeTo(target, readSize(target, dimension) + (increase ? step : -step), dimension);
  });
}

function updateLayoutButton() {
  const button = $("btn-layout-mode") as HTMLButtonElement;
  const current = layoutPreference === "auto"
    ? `Auto (${layoutModeLabel(activeLayoutMode)})`
    : layoutModeLabel(layoutPreference);
  button.textContent = `Layout: ${current}`;
  button.title = `Layout mode: ${current}. Click to cycle Auto, Large, Medium and Compact.`;
  button.setAttribute("aria-label", button.title);
}

// Only actions the current layout hides belong in More. The activity bar
// already exposes Explorer/Search/Extensions/Canvas/Calc, and window actions are
// intentionally hidden from the header, so those never duplicate the rail.
const overflowActionIds = [
  "btn-undo",
  "btn-redo",
  "btn-save",
  "btn-saveas",
  "btn-outline",
  "btn-pdf",
  "btn-tpl",
  "btn-new-window",
  "btn-window-switcher",
];
// Rail-backed actions (Explorer, Find Files, Extensions, Canvas, Calc) are
// deliberately not mirrored here; the activity rail is their home.

function closeToolbarOverflow() {
  $("toolbar-overflow-menu").classList.add("hidden");
  $("btn-toolbar-overflow").setAttribute("aria-expanded", "false");
}

function appendOverflowItem(label: string, title: string, run: () => void, disabled = false) {
  const item = document.createElement("button");
  item.type = "button";
  item.className = "toolbar-overflow-item";
  item.textContent = label;
  item.disabled = disabled;
  item.title = title;
  item.setAttribute("role", "menuitem");
  item.addEventListener("click", () => {
    closeToolbarOverflow();
    run();
  });
  $("toolbar-overflow-menu").appendChild(item);
}

function cycleUiScale() {
  const select = $("ui-scale") as HTMLSelectElement;
  const current = Number(select.value);
  const index = UI_SCALE_VALUES.findIndex((value) => Math.abs(value - current) < 0.001);
  const next = UI_SCALE_VALUES[(index + 1) % UI_SCALE_VALUES.length] ?? 1;
  applyUiScale(next);
}

function cycleBuiltinTheme() {
  const index = themeIds.indexOf(activeBuiltinTheme);
  const next = themeIds[(index + 1) % themeIds.length] ?? DEFAULT_BUILTIN_THEME;
  applyBuiltinTheme(next);
}

function cycleEditorFont() {
  const keys = Object.keys(editorFonts);
  const select = $("editor-font") as HTMLSelectElement;
  const index = keys.indexOf(select.value);
  applyEditorFont(keys[(index + 1) % keys.length] ?? "default");
}

function refreshToolbarOverflow() {
  const menu = $("toolbar-overflow-menu");
  menu.replaceChildren();
  appendOverflowItem("New File", "Create a file in the current Explorer folder", () => {
    void createExplorerEntry("file");
  });
  appendOverflowItem("New Folder", "Create a folder in the current Explorer folder", () => {
    void createExplorerEntry("directory");
  });
  const scaleSelect = $("ui-scale") as HTMLSelectElement;
  appendOverflowItem(`UI ${Math.round(Number(scaleSelect.value) * 100)}%`, "Cycle interface size", cycleUiScale);
  const themeSelect = $("theme-select") as HTMLSelectElement;
  appendOverflowItem(
    `Theme: ${themeSelect.selectedOptions[0]?.textContent?.trim() || activeBuiltinTheme}`,
    "Cycle interface theme",
    cycleBuiltinTheme,
  );
  const fontSelect = $("editor-font") as HTMLSelectElement;
  appendOverflowItem(
    `Code font: ${fontSelect.selectedOptions[0]?.textContent?.trim() || fontSelect.value}`,
    "Cycle editor font",
    cycleEditorFont,
  );
  appendOverflowItem("Settings…", "Open Talos settings", openSettingsDialog);

  for (const id of overflowActionIds) {
    const source = document.getElementById(id) as HTMLButtonElement | null;
    if (!source || source.getClientRects().length > 0) continue;
    appendOverflowItem(
      source.textContent?.trim() || id,
      source.title || source.textContent?.trim() || id,
      () => source.click(),
      source.disabled,
    );
  }
}

function openToolbarOverflow() {
  const button = $("btn-toolbar-overflow");
  const menu = $("toolbar-overflow-menu");
  refreshToolbarOverflow();
  const rect = button.getBoundingClientRect();
  menu.style.top = `${Math.round(rect.bottom + 4)}px`;
  menu.style.right = `${Math.max(8, Math.round(window.innerWidth - rect.right))}px`;
  menu.classList.remove("hidden");
  button.setAttribute("aria-expanded", "true");
  (menu.querySelector<HTMLButtonElement>("button:not(:disabled)") ?? menu.querySelector<HTMLButtonElement>("button"))?.focus();
}

function installToolbarOverflow() {
  $("btn-toolbar-overflow").addEventListener("click", () => {
    if ($("toolbar-overflow-menu").classList.contains("hidden")) openToolbarOverflow();
    else closeToolbarOverflow();
  });
  document.addEventListener("pointerdown", (event) => {
    if ($("toolbar-overflow-menu").classList.contains("hidden")) return;
    const target = event.target as Node | null;
    if ($("toolbar-overflow-menu").contains(target) || $("btn-toolbar-overflow").contains(target)) return;
    closeToolbarOverflow();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeToolbarOverflow();
  });
  window.addEventListener("resize", closeToolbarOverflow);
}

function syncLayout(reason: string) {
  const size = currentAppSize();
  const mode = resolveLayoutMode(layoutPreference, size);
  if (mode !== activeLayoutMode || document.documentElement.dataset.layoutMode !== mode) {
    activeLayoutMode = mode;
    document.documentElement.dataset.layoutMode = mode;
  }
  if (mode !== "compact") closeToolbarOverflow();
  applyPanelSize(mode);
  syncSidePane();
  updateLayoutButton();
  const panel = $("panel");
  const sidePane = preferredSidePane();
  const signature = [
    reason,
    mode,
    Math.round(size.width),
    Math.round(size.height),
    panel.classList.contains("hidden") ? "panel-hidden" : panel.style.flexBasis,
    $("editor-region").classList.contains("panel-maximized") ? "maximized" : "normal",
    sidePane ? `${sidePane.id}:${sidePane.style.flexBasis}` : "no-side",
  ].join("|");
  if (signature !== layoutSignature) {
    layoutSignature = signature;
    scheduleEditorMeasure();
  }
}

function scheduleLayoutSync(reason = "resize") {
  if (layoutSyncFrame) return;
  layoutSyncFrame = requestAnimationFrame(() => {
    layoutSyncFrame = 0;
    syncLayout(reason);
  });
}

function installLayoutObserver() {
  if (typeof ResizeObserver === "undefined") return;
  const observer = new ResizeObserver(() => scheduleLayoutSync("observer"));
  observer.observe($("app"));
  observer.observe($("main"));
}

function installWorkspaceResizers() {
  installResizeHandle(
    $("side-splitter"),
    () => preferredSidePane(),
    "x"
  );
  installResizeHandle($("panel-splitter"), () => $("panel"), "y");
  window.addEventListener("resize", () => scheduleLayoutSync("window"));
  installLayoutObserver();
  $("btn-layout-mode").addEventListener("click", () => {
    layoutPreference = nextLayoutPreference(layoutPreference);
    setWindowValue("talos.layout-mode", layoutPreference);
    scheduleLayoutSync("preference");
    say(`Layout mode: ${layoutPreference === "auto" ? "Auto" : layoutModeLabel(layoutPreference)}`);
  });
}

function installExplorerResizer() {
  const handle = $("explorer-splitter");
  const explorer = $("architecture");
  const workspace = $("workspace-body");
  const clampSize = (size: number, min: number, max: number) => Math.max(min, Math.min(max, size));
  const bounds = () => {
    const available = workspace.getBoundingClientRect().width;
    const min = Math.min(220, Math.max(180, available - 360));
    const max = Math.max(min + 40, Math.min(480, available - 360));
    return { min, max };
  };
  const applySize = (size: number, persist: boolean) => {
    const { min, max } = bounds();
    const next = Math.round(clampSize(size, min, max));
    explorer.style.flexBasis = `${next}px`;
    explorer.style.width = `${next}px`;
    handle.setAttribute("aria-valuemin", String(min));
    handle.setAttribute("aria-valuemax", String(max));
    handle.setAttribute("aria-valuenow", String(next));
    if (persist) setWindowValue("talos.explorer-size", String(next));
    scheduleEditorMeasure();
  };
  const sync = () => {
    const open = !explorer.classList.contains("hidden") && !explorer.classList.contains("fullscreen");
    handle.classList.toggle("hidden", !open);
    const { min, max } = bounds();
    handle.setAttribute("aria-valuemin", String(min));
    handle.setAttribute("aria-valuemax", String(max));
    handle.setAttribute("aria-valuenow", String(Math.round(explorer.getBoundingClientRect().width)));
  };
  const stored = Number(getWindowValue("talos.explorer-size"));
  if (Number.isFinite(stored) && stored > 0) applySize(stored, false);

  let drag: { x: number; width: number } | null = null;
  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    drag = { x: event.clientX, width: explorer.getBoundingClientRect().width };
    handle.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  handle.addEventListener("pointermove", (event) => {
    if (!drag) return;
    applySize(drag.width + event.clientX - drag.x, true);
  });
  const endDrag = (event: PointerEvent) => {
    if (!drag) return;
    drag = null;
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
  };
  handle.addEventListener("pointerup", endDrag);
  handle.addEventListener("pointercancel", endDrag);
  handle.addEventListener("keydown", (event) => {
    const delta = event.key === "ArrowLeft" ? -16 : event.key === "ArrowRight" ? 16 : 0;
    if (!delta) return;
    event.preventDefault();
    applySize(explorer.getBoundingClientRect().width + delta, true);
  });
  new MutationObserver(sync).observe(explorer, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("resize", sync);
  sync();
}

let sessionDocVersion = 0;
let lastPersistedSessionKey = "";

function persistEditorTabs() {
  if (!($("restore-session-on-startup") as HTMLInputElement).checked) return;
  // Selection-only changes also schedule a save; if no document changed
  // since the last successful persist, re-serializing every dirty tab
  // (full-text copies) is pure waste.
  const persistKey = `${sessionDocVersion}:${editorTabs.length}:${activeTab?.id ?? 0}:${recentlyClosedTabs.length}`;
  if (persistKey === lastPersistedSessionKey) return;
  const serialize = (tab: EditorTab): DocumentTabSession => ({
    path: tab.path,
    suggestedName: tab.suggestedName,
    anchor: tab.state.selection.main.anchor,
    head: tab.state.selection.main.head,
    scrollTop: tab === activeTab ? view.scrollDOM.scrollTop : tab.scrollTop,
    scrollLeft: tab === activeTab ? view.scrollDOM.scrollLeft : tab.scrollLeft,
    ...(tab.dirty ? { contents: tab.state.doc.toString() } : {}),
  });
  try {
    setWindowValue(
      "talos.editor-session",
      JSON.stringify({
        version: 1,
        documents: editorTabs.map(serialize),
        activeIndex: Math.max(0, editorTabs.indexOf(activeTab!)),
        closedTabs: recentlyClosedTabs.map(serialize),
      }),
    );
    lastPersistedSessionKey = persistKey;
  } catch (error) {
    say(`Could not persist editor session: ${String(error)}`);
  }
}

function scheduleEditorSessionSave() {
  if (tabSessionTimer) window.clearTimeout(tabSessionTimer);
  tabSessionTimer = window.setTimeout(() => {
    tabSessionTimer = 0;
    // Serializing every dirty document and writing it to localStorage can
    // stall the main thread. Wait for an idle slot so typing stays responsive.
    whenIdle(persistEditorTabs, 1500);
  }, 800);
}

function renderDocumentTabs() {
  const strip = $("document-tabs");
  strip.textContent = "";
  for (const [index, tab] of editorTabs.entries()) {
    const button = document.createElement("div");
    button.className = `document-tab${tab === activeTab ? " active" : ""}`;
    button.dataset.tabId = String(tab.id);
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", String(tab === activeTab));
    button.tabIndex = tab === activeTab ? 0 : -1;
    button.title = tab.path ?? tab.suggestedName ?? "Working file";
    const name = document.createElement("span");
    name.className = "document-tab-name";
    name.textContent = fileNameFromPath(tab.path ?? tab.suggestedName ?? "Working file");
    button.appendChild(name);
    if (tab.dirty) {
      const marker = document.createElement("span");
      marker.className = "document-tab-dirty";
      marker.setAttribute("aria-label", "Modified");
      marker.textContent = "●";
      button.appendChild(marker);
    }
    const close = document.createElement("button");
    close.className = "document-tab-close";
    close.type = "button";
    close.setAttribute("aria-label", `Close ${name.textContent}`);
    close.textContent = "×";
    close.addEventListener("click", (event) => {
      event.stopPropagation();
      void guard(() => closeEditorTab(tab));
    });
    button.appendChild(close);
    button.addEventListener("click", () => activateEditorTab(tab));
    button.addEventListener("auxclick", (event) => {
      if (event.button === 1) {
        event.preventDefault();
        void guard(() => closeEditorTab(tab));
      }
    });
    button.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      showTabContextMenu(tab, event.clientX, event.clientY);
    });
    button.addEventListener("keydown", (event) => {
      if (event.key === "Delete" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        void guard(() => closeEditorTab(tab));
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        activateEditorTab(editorTabs[nextDocumentIndex(index, editorTabs.length, event.key === "ArrowRight" ? 1 : -1)]);
      }
    });
    strip.appendChild(button);
  }
  syncSplitTabOptions();
}

// Update just the active tab's dirty dot instead of rebuilding the whole
// strip (and all its listeners) on every keystroke.
function syncActiveTabDirty() {
  if (!activeTab) return;
  const button = $("document-tabs").querySelector<HTMLElement>(
    `.document-tab[data-tab-id="${activeTab.id}"]`,
  );
  if (!button) {
    renderDocumentTabs();
    return;
  }
  const marker = button.querySelector<HTMLElement>(".document-tab-dirty");
  if (activeTab.dirty && !marker) {
    const dot = document.createElement("span");
    dot.className = "document-tab-dirty";
    dot.setAttribute("aria-label", "Modified");
    dot.textContent = "●";
    button.insertBefore(dot, button.querySelector(".document-tab-close"));
  } else if (!activeTab.dirty && marker) {
    marker.remove();
  }
}

let closeTabContextMenu: (() => void) | null = null;

function showTabContextMenu(tab: EditorTab, x: number, y: number) {
  closeTabContextMenu?.();
  const menu = document.createElement("div");
  menu.className = "document-tab-context";
  menu.setAttribute("role", "menu");
  menu.style.left = `${Math.min(x, window.innerWidth - 180)}px`;
  menu.style.top = `${Math.min(y, window.innerHeight - 80)}px`;
  const dismiss = (event: MouseEvent) => {
    if (!menu.contains(event.target as Node)) close();
  };
  const close = () => {
    menu.remove();
    document.removeEventListener("pointerdown", dismiss);
    if (closeTabContextMenu === close) closeTabContextMenu = null;
  };
  closeTabContextMenu = close;
  const closeItem = document.createElement("button");
  closeItem.type = "button";
  closeItem.setAttribute("role", "menuitem");
  closeItem.textContent = "Close Tab";
  closeItem.addEventListener("click", () => {
    close();
    void guard(() => closeEditorTab(tab));
  });
  const reopenItem = document.createElement("button");
  reopenItem.type = "button";
  reopenItem.setAttribute("role", "menuitem");
  reopenItem.textContent = "Reopen Closed Tab";
  reopenItem.disabled = recentlyClosedTabs.length === 0;
  reopenItem.addEventListener("click", () => {
    close();
    reopenEditorTab();
  });
  menu.append(closeItem, reopenItem);
  document.body.appendChild(menu);
  window.setTimeout(() => {
    if (closeTabContextMenu === close) document.addEventListener("pointerdown", dismiss);
  }, 0);
}

function activateEditorTab(tab: EditorTab | undefined) {
  if (!tab || tab === activeTab) {
    view.focus();
    return;
  }
  const previousActive = activeTab;
  if (activeTab) {
    activeTab.state = view.state;
    activeTab.scrollTop = view.scrollDOM.scrollTop;
    activeTab.scrollLeft = view.scrollDOM.scrollLeft;
  }
  activeTab = tab;
  // Split view must never mirror the primary tab: swap sides instead.
  if (splitView && splitTab === tab && previousActive && previousActive !== tab && editorTabs.includes(previousActive)) {
    splitTab = previousActive;
    splitView.setState(createSplitState(previousActive));
    syncSplitTabOptions();
  }
  currentPath = tab.path;
  breadcrumbPath = tab.path;
  suggestedName = tab.suggestedName ?? undefined;
  diskRevision = tab.revision;
  dirty = tab.dirty;
  savedDoc = tab.savedDoc;
  currentLanguageName = tab.languageName;
  setDiagnosticsLanguage(currentLanguageName);
  const scrollTop = tab.scrollTop;
  view.setState(tab.state);
  restoreEditorScroll(scrollTop, tab.scrollLeft, tab);
  refreshBreakpointDecorations(view);
  view.dispatch({ effects: setDebugLineEffect.of(null) });
  scheduleSemanticTokens(view);
  scheduleInlayHints(view);
  syncWelcomeOverlay();
  linterProblemRows = tab.problemRows;
  runProblemRows = tab.runProblemRows ?? [];
  problemRows = [...linterProblemRows, ...runProblemRows];
  if (!$("panel").classList.contains("hidden") && !$("problems").classList.contains("hidden")) {
    renderProblems();
  }
  syncHistoryButtons(view.state);
  scheduleEditorChrome();
  renderMeter(
    measure(
      problemRows.map((row) => row.severity),
      tab.state.doc.lines
    )
  );
  selectExplorerPath(tab.path ?? null);
  refreshTitle();
  renderDocumentTabs();
  if (tab.path) setWindowValue("talos.open-file", tab.path);
  // Linting can parse the whole document; let the tab finish painting first.
  whenIdle(() => {
    if (activeTab === tab) {
      forceLinting(view);
      void syncLanguageIntelligence(tab.path);
    }
  }, 350);
  scheduleOutline();
  scheduleHtmlPreviewRefresh();
  scheduleEditorSessionSave();
  // Session-restored and extensionless tabs reach this branch with no language
  // yet. Detect from the path, filename, shebang, or content as soon as the tab
  // becomes visible, so highlighting never depends on a manual selection.
  if (!tab.languageName && !tab.languageManual && tab.state.doc.length > 0) {
    void autoDetectLanguageIfNeeded(tab);
  }
  view.focus();
}

function showNewUntitledTab(name: string | null = null, contents = "") {
  breadcrumbPath = null;
  const state = createEditorState(contents, view.state);
  const tab: EditorTab = {
    id: nextTabId++,
    path: null,
    suggestedName: name,
    anchor: 0,
    head: 0,
    scrollTop: 0,
    scrollLeft: 0,
    state,
    savedDoc: null,
    revision: null,
    dirty: contents.length > 0,
    languageName: "",
    problemRows: [],
  };
  tabRegistry.open(tab);
  activateEditorTab(tab);
  void setLanguage(name ?? "", tab);
  void syncLanguageIntelligence(null);
  renderDocumentTabs();
}

async function openSnapshotInTab(path: string, snapshot: { contents: string; revision: string; binary: boolean }) {
  const state = createEditorState(snapshot.contents, view.state);
  const tab: EditorTab = {
    id: nextTabId++,
    path,
    suggestedName: null,
    anchor: 0,
    head: 0,
    scrollTop: 0,
    scrollLeft: 0,
    state,
    savedDoc: state.doc,
    revision: snapshot.revision,
    dirty: false,
    languageName: "",
    problemRows: [],
  };
  const opened = tabRegistry.open(tab);
  if (!opened.created) {
    activateEditorTab(opened.tab);
    return;
  }
  activateEditorTab(tab);
  setWindowValue("talos.open-file", path);
  try {
    await setLanguage(path, tab);
  } catch (error) {
    // The file itself is already open; a missing optional language package
    // must never turn into a failed open.
    say(`Opened ${fileNameFromPath(path)} as plain text: ${String(error)}`);
  }
  renderDocumentTabs();
}

async function closeEditorTab(tab: EditorTab) {
  if (tab.dirty) {
    activateEditorTab(tab);
    const choice = await askUnsavedChanges(`Save changes to ${fileNameFromPath(tab.path ?? tab.suggestedName ?? "Working file")} before closing?`);
    if (choice === "cancel") return;
    if (choice === "save") {
      await saveFile();
      if (tab.dirty) return;
    }
  }
  if (tab === activeTab) {
    tab.state = view.state;
    tab.scrollTop = view.scrollDOM.scrollTop;
    tab.scrollLeft = view.scrollDOM.scrollLeft;
  }
  const closingIndex = editorTabs.indexOf(tab);
  if (closingIndex < 0) return;
  tabRegistry.close(tab);
  if (tab === activeTab) {
    activeTab = null;
    if (!editorTabs.length) {
      showNewUntitledTab();
      return;
    }
    activateEditorTab(editorTabs[Math.min(closingIndex, editorTabs.length - 1)]);
  } else {
    renderDocumentTabs();
  }
  scheduleEditorSessionSave();
}

function reopenEditorTab() {
  const tab = tabRegistry.reopen();
  if (!tab) return;
  activateEditorTab(tab);
}

function switchEditorTab(direction: -1 | 1) {
  const current = editorTabs.indexOf(activeTab!);
  activateEditorTab(editorTabs[nextDocumentIndex(current, editorTabs.length, direction)]);
}

// ---------- Files ----------
// Per-tab request tokens keep a slow language load from overwriting a newer
// automatic detection or an explicit choice made by the user.
const languageRequests = new WeakMap<EditorTab, number>();
let languageRequestSeq = 0;

async function applyLanguageDescription(desc: LanguageDescription | null, tab: EditorTab | null = activeTab): Promise<void> {
  if (!tab) return;
  const request = ++languageRequestSeq;
  languageRequests.set(tab, request);
  // A lazy CodeMirror parser is an optional add-on library: if its chunk fails
  // to load, degrade to plain text instead of rejecting into file-open,
  // reload, template, or tab-activation paths. Highlighting must never block
  // opening a document, and it never participates in Run/Build.
  let effectiveDesc = desc;
  let support: Awaited<ReturnType<LanguageDescription["load"]>> | never[] = [];
  let loadFailed = false;
  if (desc) {
    try {
      support = await desc.load();
    } catch (error) {
      loadFailed = true;
      effectiveDesc = null;
      support = [];
      console.warn(`Syntax highlighting unavailable for ${desc.name}; continuing as plain text:`, error);
    }
  }
  if (languageRequests.get(tab) !== request) return;
  if (loadFailed && tab === activeTab) {
    say(`Opened ${fileNameFromPath(tab.path ?? tab.suggestedName ?? "document")} as plain text: its syntax highlighting package could not be loaded.`);
  }
  tab.languageName = effectiveDesc ? effectiveDesc.name : "";
  if (tab === activeTab) {
    // Reconfigure language without replacing editor state so undo/selection
    // survive automatic detection and manual mode switches.
    const scrollTop = view.scrollDOM.scrollTop;
    const scrollLeft = view.scrollDOM.scrollLeft;
    view.dispatch({ effects: langCompartment.reconfigure(support) });
    tab.state = view.state;
    restoreEditorScroll(scrollTop, scrollLeft, tab);
    currentLanguageName = tab.languageName;
    setDiagnosticsLanguage(currentLanguageName);
    updateActiveFileStatus();
    whenIdle(() => {
      if (activeTab === tab) forceLinting(view);
    }, 350);
    scheduleOutline();
    void syncLanguageIntelligence(tab.path);
  } else {
    tab.state = tab.state.update({
      effects: langCompartment.reconfigure(support),
    }).state;
  }
}

function findLanguageDescription(name: string): LanguageDescription | undefined {
  const query = name.trim().toLowerCase();
  if (!query) return undefined;
  return languages.find((l) =>
    l.name.toLowerCase() === query ||
    l.alias.some((a) => a.toLowerCase() === query) ||
    l.extensions.some((e) => e.toLowerCase() === query.replace(/^\./, ""))
  ) ?? languages.find((l) => l.name.toLowerCase().includes(query) || l.alias.some((a) => a.toLowerCase().includes(query)));
}

async function setLanguageByName(name: string, tab: EditorTab | null = activeTab, manual = false): Promise<boolean> {
  if (!tab) return false;
  const desc = findLanguageDescription(name);
  if (!desc) return false;
  if (manual) tab.languageManual = true;
  await applyLanguageDescription(desc, tab);
  return true;
}

async function setLanguage(fileName: string, tab: EditorTab | null = activeTab) {
  if (!tab) return;
  const text = tab.state.doc.toString();
  const matched = LanguageDescription.matchFilename(languages, fileNameFromPath(fileName));
  if (matched) {
    // `.h` is catalogued as C, but C++ headers are common. Let the content win
    // when it is clearly C++.
    const refined = refineLanguageByContent(matched.name, text);
    if (refined && await setLanguageByName(refined, tab)) return;
    await applyLanguageDescription(matched, tab);
    return;
  }
  const name = detectLanguageNameFromContent(text);
  if (name && await setLanguageByName(name, tab)) return;
  // No detection matched; fall back to plain text.
  await applyLanguageDescription(null, tab);
}

let languageDetectTimer: number | null = null;
function scheduleLanguageDetect(): void {
  if (languageDetectTimer !== null) window.clearTimeout(languageDetectTimer);
  languageDetectTimer = window.setTimeout(() => {
    languageDetectTimer = null;
    void autoDetectLanguageIfNeeded();
  }, 350);
}

async function autoDetectLanguageIfNeeded(tab: EditorTab | null = activeTab): Promise<void> {
  if (!tab || tab.languageManual) return;
  if (tab.languageName) return;
  const text = tab.state.doc.toString();
  if (!text.trim()) return;
  try {
    const source = tab.path ?? tab.suggestedName ?? "";
    const matched = LanguageDescription.matchFilename(languages, fileNameFromPath(source));
    if (matched) {
      const refined = refineLanguageByContent(matched.name, text);
      if (refined && await setLanguageByName(refined, tab)) return;
      await applyLanguageDescription(matched, tab);
      return;
    }
    const name = detectLanguageNameFromContent(text);
    const desc = name ? findLanguageDescription(name) : undefined;
    // Leave an unrecognised document on plain text without dispatching an
    // empty reconfigure on every typing pause; a later edit may still match.
    if (desc) await applyLanguageDescription(desc, tab);
  } catch (error) {
    say(`Could not enable syntax highlighting for ${fileNameFromPath(tab.path ?? tab.suggestedName ?? "this document")}: ${String(error)}`);
  }
}

function openSetLanguageDialog(): void {
  const dialog = $("set-language-dialog") as HTMLDialogElement;
  const input = $("set-language-input") as HTMLInputElement;
  const status = $("set-language-status");
  input.value = currentLanguageName;
  status.textContent = "Languages are detected automatically. Choose a mode only to override the detected language.";
  if (!dialog.open) dialog.showModal();
  input.focus();
  input.select();
}

async function loadPath(path: string) {
  // If the PDF is using the whole area, step aside instead of closing it —
  // that keeps code, terminal/Ollama and the PDF usable at the same time.
  if (isPdfFocused()) ($("pdf-focus") as HTMLButtonElement).click();
  const existingIndex = findDocumentIndex(editorTabs, path);
  if (existingIndex >= 0) {
    activateEditorTab(editorTabs[existingIndex]);
    await checkExternalFileRevision();
    return;
  }
  const snapshot = await readFileSnapshot(path);
  if (!snapshot) throw new Error(`The file no longer exists: ${path}`);
  if (snapshot.binary) {
    await openBinaryUi(path);
    return;
  }
  await openSnapshotInTab(path, snapshot);
}

async function openAny(path: string) {
  rememberRecent(path);
  breadcrumbPath = path;
  selectExplorerPath(path);
  updateBreadcrumbs();
  const name = fileNameFromPath(path).toLowerCase();
  if (name.endsWith(".pdf")) {
    closeHtmlPreview();
    toggleOutline(false);
    await openPdf(path);
    return;
  }
  if (isImagePath(name)) {
    await openCanvasUi(path);
    return;
  }
  await loadPath(path);
}

async function openFile() {
  const picked = await open({ multiple: false, directory: false });
  if (typeof picked !== "string") return;
  await openAny(picked);
}

async function openPdfDialog() {
  const picked = await open({
    multiple: false,
    directory: false,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (typeof picked !== "string") return;
  breadcrumbPath = picked;
  selectExplorerPath(picked);
  updateBreadcrumbs();
  closeHtmlPreview();
  toggleOutline(false);
  await openPdf(picked);
}

async function openBinaryDialog() {
  const picked = await open({
    multiple: false,
    directory: false,
    title: "Open binary file (read-only preview)",
  });
  if (typeof picked !== "string") return;
  rememberRecent(picked);
  breadcrumbPath = picked;
  selectExplorerPath(picked);
  updateBreadcrumbs();
  await openBinaryUi(picked);
}

async function askFileConflict(path: string): Promise<"reload" | "overwrite" | "cancel"> {
  const dialog = $("file-conflict-dialog") as HTMLDialogElement;
  $("file-conflict-path").textContent = path;
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener(
      "close",
      () => {
        const choice = dialog.returnValue;
        resolve(choice === "reload" || choice === "overwrite" ? choice : "cancel");
      },
      { once: true },
    );
  });
}

async function askUnsavedChanges(message: string): Promise<"save" | "discard" | "cancel"> {
  $("close-confirm-message").textContent = message;
  const dialog = $("close-confirm-dialog") as HTMLDialogElement;
  if (dialog.open) {
    // Reuse a stale dialog safely: let its pending close event settle first so
    // it cannot resolve this call with the previous return value.
    const settled = new Promise<void>((resolve) => {
      dialog.addEventListener("close", () => resolve(), { once: true });
    });
    dialog.close("cancel");
    await settled;
  }
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener(
      "close",
      () => {
        const choice = dialog.returnValue;
        resolve(choice === "save" || choice === "discard" ? choice : "cancel");
      },
      { once: true },
    );
  });
}

async function saveFile(forceDialog = false) {
  let path = currentPath;
  const readOnlyAppImageFile = !!path && isReadOnlyAppImagePath(path);
  if (!path || forceDialog || readOnlyAppImageFile) {
    if (readOnlyAppImageFile && !forceDialog) {
      say("This file is bundled read-only inside the AppImage. Choose a writable location to save a copy.");
    }
    const defaultPath = path && (android || readOnlyAppImageFile)
      ? fileNameFromPath(path)
      : path ?? suggestedName;
    const chosen = await save({ defaultPath });
    if (!chosen) return;
    path = chosen;
  }
  if (path !== currentPath && findDocumentIndex(editorTabs, path) >= 0) {
    throw new Error("That file is already open in another tab. Activate its tab before saving to it.");
  }
  if (localStorage.getItem("talos.format-on-save") === "true") {
    await formatCurrentDocument().catch(() => false);
  }
  const documentAtSave = view.state.doc;
  let expectedRevision =
    path === currentPath
      ? diskRevision
      : (await isAndroid() ? null : (await readFileSnapshot(path))?.revision ?? null);

  while (true) {
    const result: CheckedWriteResult = await writeText(
      path,
      documentAtSave.toString(),
      expectedRevision,
    );
    if (result.status === "saved") {
      currentPath = path;
      // The breadcrumb prefers breadcrumbPath over currentPath, so a Save As
      // must move it too or the header keeps pointing at the old file.
      breadcrumbPath = path;
      if (activeTab) {
        activeTab.path = path;
        activeTab.suggestedName = null;
        activeTab.revision = result.revision;
      }
      diskRevision = result.revision;
      setWindowValue("talos.open-file", path);
      savedDoc = documentAtSave;
      dirty = !savedDoc.eq(view.state.doc);
      if (activeTab) {
        activeTab.savedDoc = savedDoc;
        activeTab.dirty = dirty;
        activeTab.state = view.state;
      }
      refreshTitle();
      renderDocumentTabs();
      scheduleEditorSessionSave();
      await setLanguage(path);
      return;
    }

    const choice = await askFileConflict(path);
    if (choice === "cancel") return;
    if (choice === "reload") {
      if (!result.snapshot) {
        say(`The file was deleted outside Talos: ${path}`);
        return;
      }
      if (result.snapshot.binary) {
        say(`Cannot reload ${fileNameFromPath(path)}: the file now contains binary data.`);
        return;
      }
      replaceDocument(result.snapshot.contents, true);
      if (activeTab) activeTab.verifiedBaseline = undefined;
      currentPath = path;
      if (activeTab) {
        activeTab.path = path;
        activeTab.suggestedName = null;
        activeTab.revision = result.snapshot.revision;
      }
      diskRevision = result.snapshot.revision;
      if (activeTab) activeTab.revision = diskRevision;
      setWindowValue("talos.open-file", path);
      refreshTitle();
      await setLanguage(path);
      say("Reloaded the newer file from disk.");
      return;
    }
    expectedRevision = result.snapshot?.revision ?? null;
  }
}

// ---------- Run + Output ----------
interface RunResult {
  stdout: string;
  stderr: string;
  code: number;
  language: string;
}

type RunEvent =
  | { type: "start"; id: string; language: string }
  | { type: "output"; id: string; stream: string; text: string }
  | { type: "end"; id: string; code: number }
  | { type: "error"; id: string; message: string };

type RunUnlisten = () => void;

let activeRunId: string | null = null;
let activeRunStartedAt = 0;
let activeRunLanguage = "Program";
let activeRunUnlisten: RunUnlisten | null = null;

// Output chunks arrive in small pieces from a possibly long-running program;
// without a bound the panel DOM grows forever. Keep the newest chunks and
// drop the oldest (the full stream is not retained anywhere else either).
const MAX_OUTPUT_NODES = 1000;

function appendBounded(el: HTMLElement, text: string, cls = "") {
  const s = document.createElement("span");
  s.className = cls;
  s.textContent = text;
  el.appendChild(s);
  while (el.childElementCount > MAX_OUTPUT_NODES) {
    el.firstElementChild?.remove();
  }
  el.scrollTop = el.scrollHeight;
}

function appendOut(text: string, cls = "") {
  appendBounded($("output"), text, cls);
}

function appendBuild(text: string, cls = "") {
  appendBounded($("build-output"), text, cls);
}

// Debug Console: a structured transcript of run/build sessions (start,
// interleaved output, exit), separate from the raw Output channel.
function appendDebug(text: string, cls = "") {
  appendBounded($("debug-output"), text, cls);
}

function setDebugStatus(text: string) {
  $("debug-status").textContent = text;
}

let activeRunStdout = "";
let activeRunStderr = "";
const MAX_RUN_CAPTURE_TEXT = 64_000;

function captureRunText(stream: string, text: string) {
  if (stream === "stderr") activeRunStderr = `${activeRunStderr}${text}`.slice(-MAX_RUN_CAPTURE_TEXT);
  else activeRunStdout = `${activeRunStdout}${text}`.slice(-MAX_RUN_CAPTURE_TEXT);
}

// Autosave (opt-in): after edits settle, save only when the file on disk is
// still at the revision we last saw — a changed-on-disk file keeps the
// normal conflict dialog on manual save instead of being stomped.
let autosaveTimer: number | null = null;
function scheduleAutosave() {
  if (localStorage.getItem("talos.autosave") !== "true") return;
  if (autosaveTimer !== null) window.clearTimeout(autosaveTimer);
  autosaveTimer = window.setTimeout(async () => {
    autosaveTimer = null;
    if (!dirty || activeRunId || sourceControlBusy || !currentPath) return;
    try {
      const snapshot = await readFileSnapshot(currentPath);
      if (snapshot && diskRevision && snapshot.revision !== diskRevision) return;
      await saveFile();
    } catch {
      // Best-effort: manual save remains available and will surface errors.
    }
  }, 3_000);
}

// Minimap: a scaled line-density rendering of the document with a viewport
// indicator; clicking/dragging scrolls. Redraws are rAF-throttled and happen
// off the typing path (doc/viewport changes and layout syncs only).
let minimapFrame = 0;
function scheduleMinimapDraw() {
  if (document.documentElement.dataset.minimap === "off") return;
  if (minimapFrame) return;
  minimapFrame = window.requestAnimationFrame(() => {
    minimapFrame = 0;
    drawMinimap();
  });
}

function drawMinimap() {
  const canvas = $("editor-minimap") as HTMLCanvasElement | null;
  if (!canvas || document.documentElement.dataset.minimap === "off") return;
  const host = $("editor");
  const width = 92;
  const height = host.clientHeight;
  if (!height) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const doc = view.state.doc;
  const totalLines = Math.max(1, doc.lines);
  const step = Math.max(1, Math.ceil(totalLines / 1500));
  ctx.fillStyle = "rgba(148,164,173,0.38)";
  for (let lineNo = 1; lineNo <= totalLines; lineNo += step) {
    const line = doc.line(lineNo);
    const text = line.text;
    if (!text.trim()) continue;
    const indent = /^ */.exec(text)?.[0].length ?? 0;
    const x = 4 + Math.min(24, indent * 2);
    const w = Math.min(width - x - 10, Math.max(4, text.length * 0.8));
    const y = ((lineNo - 1) / totalLines) * height;
    const h = Math.max(1, (height / totalLines) * step);
    ctx.fillRect(x, y, w, Math.min(h, 3));
  }
  const ranges = view.visibleRanges;
  if (ranges.length) {
    const topLine = doc.lineAt(ranges[0].from).number;
    const bottomLine = doc.lineAt(ranges[ranges.length - 1].to).number;
    const y0 = ((topLine - 1) / totalLines) * height;
    const y1 = (bottomLine / totalLines) * height;
    ctx.fillStyle = "rgba(66,199,181,0.06)";
    ctx.fillRect(0, y0, width, Math.max(2, y1 - y0));
    ctx.strokeStyle = "rgba(66,199,181,0.28)";
    ctx.strokeRect(0.5, y0 + 0.5, width - 1, Math.max(2, y1 - y0));
  }
}

function initMinimap() {
  const canvas = $("editor-minimap") as HTMLCanvasElement;
  document.documentElement.dataset.minimap =
    // Off unless explicitly enabled in Settings — an always-on strip over
    // the editor's right edge reads as a translucent box over the text.
    localStorage.getItem("talos.minimap") === "on" ? "on" : "off";
  let dragging = false;
  const scrollToPoint = (clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.height) return;
    const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const scroller = view.scrollDOM;
    scroller.scrollTop = ratio * Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  };
  canvas.addEventListener("pointerdown", (event) => {
    dragging = true;
    canvas.setPointerCapture(event.pointerId);
    scrollToPoint(event.clientY);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (dragging) scrollToPoint(event.clientY);
  });
  canvas.addEventListener("pointerup", () => {
    dragging = false;
  });
}

function clearBuild() {
  $("build-output").textContent = "";
  setBuildStatus("Not started", "");
}

function setBuildStatus(text: string, tone: "success" | "error" | "") {
  const status = $("build-status");
  status.textContent = text;
  if (tone) status.dataset.tone = tone;
  else delete status.dataset.tone;
}

function finishBuild(result: RunResult) {
  if (result.stdout) appendBuild(result.stdout);
  if (result.stderr) appendBuild(result.stderr, "err");
  appendBuild(
    `\n— ${result.language} build finished with exit code ${result.code}\n`,
    result.code === 0 ? "ok" : "err"
  );
  setBuildStatus(result.code === 0 ? "Build succeeded" : "Build failed", result.code === 0 ? "success" : "error");
  appendDebug(`— ${result.language} build finished with exit code ${result.code}\n`, result.code === 0 ? "ok" : "err");
  if (result.code !== 0) {
    reportRunFailure(result.stderr, result.stdout, "Build", `${result.language} build failed with exit code ${result.code}`);
    void errorChronicle.recordBuildFailure({
      language: result.language,
      path: currentPath ?? breadcrumbPath ?? null,
      exitCode: result.code,
      stderr: result.stderr,
      stdout: result.stdout,
    });
  }
}

function setRunInputVisible(visible: boolean) {
  $("output-input-bar").classList.toggle("hidden", !visible);
  ($("run-input") as HTMLInputElement).disabled = !visible;
}

function clearActiveRunListener() {
  if (!activeRunUnlisten) return;
  const unlisten = activeRunUnlisten;
  activeRunUnlisten = null;
  unlisten();
}

function handleRunEvent(event: RunEvent) {
  if (!activeRunId || event.id !== activeRunId) return;
  if (event.type === "start") {
    activeRunLanguage = event.language;
    errorChronicle.beginRun(event.id, event.language, currentPath ?? breadcrumbPath ?? null);
    const where = currentPath ?? breadcrumbPath ?? "editor contents";
    appendDebug(`▶ ${event.language} started — ${where}\n`, "dim");
    setDebugStatus(`Running ${event.language}…`);
    return;
  }
  if (event.type === "output") {
    errorChronicle.captureRunOutput(event.id, event.stream, event.text);
    captureRunText(event.stream, event.text);
    appendOut(event.text, event.stream === "stderr" ? "err" : "");
    appendDebug(event.text, event.stream === "stderr" ? "err" : "");
    return;
  }
  if (event.type === "error") {
    void errorChronicle.failRun(event.id, event.message);
    appendOut(`${event.message}\n`, "err");
    appendDebug(`${event.message}\n`, "err");
    setDebugStatus("Run error");
    reportRunFailure(activeRunStderr, activeRunStdout, "Run", event.message || "Run failed");
    return;
  }
  const ms = Math.round(performance.now() - activeRunStartedAt);
  appendOut(
    `\n— ${activeRunLanguage} finished with exit code ${event.code} in ${ms} ms\n`,
    event.code === 0 ? "ok" : "err"
  );
  appendDebug(`— ${activeRunLanguage} finished with exit code ${event.code} in ${ms} ms\n`, event.code === 0 ? "ok" : "err");
  setDebugStatus(event.code === 0 ? "Finished cleanly" : `Exited with code ${event.code}`);
  void errorChronicle.finishRun(event.id, event.code);
  if (event.code !== 0) {
    reportRunFailure(activeRunStderr, activeRunStdout, "Run", `Program exited with code ${event.code}`);
  }
  activeRunId = null;
  setRunInputVisible(false);
  clearActiveRunListener();
}

function sendRunInput() {
  const input = $("run-input") as HTMLInputElement;
  const text = input.value;
  if (!text) return;
  input.value = "";
  const id = activeRunId;
  if (!id) {
    appendOut("No program is waiting for input.\n", "err");
    return;
  }
  appendOut(`${text}\n`, "dim");
  void invoke("run_write_stdin", { id, text: `${text}\n` }).catch((e: unknown) => {
    appendOut(`Could not send input: ${String(e)}\n`, "err");
  });
}

function runArguments(): string {
  const value = ($("run-args") as HTMLInputElement).value.trim();
  return value.length <= 4096 && !value.includes("\0") ? value : "";
}

// Maps a file extension to the run-language id in languages/*.json. Keep this
// aligned with the bundled configs so an unsaved file can be run from its
// suggested name and the status label uses the right language.
const RUN_LANGUAGE_BY_EXTENSION: Record<string, string> = {
  py: "python",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  tsx: "typescript",
  c: "c",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  rs: "rust",
  go: "go",
  java: "java",
  cs: "csharp",
  sh: "bash",
  bash: "bash",
  zsh: "zsh",
  fish: "fish",
  php: "php",
  rb: "ruby",
  r: "r",
  sql: "sql",
  pl: "perl",
  pm: "perl",
  lua: "lua",
  kt: "kotlin",
  kts: "kotlin",
  scala: "scala",
  sc: "scala",
  groovy: "groovy",
  clj: "clojure",
  cljs: "clojure",
  swift: "swift",
  dart: "dart",
  d: "d",
  nim: "nim",
  zig: "zig",
  cr: "crystal",
  hs: "haskell",
  ml: "ocaml",
  mli: "ocaml",
  fs: "fsharp",
  fsx: "fsharp",
  f: "fortran",
  for: "fortran",
  f90: "fortran",
  f95: "fortran",
  f03: "fortran",
  f08: "fortran",
  pas: "pascal",
  pp: "pascal",
  cob: "cobol",
  cbl: "cobol",
  asm: "assembly",
  nasm: "assembly",
  v: "verilog",
  sv: "verilog",
  vhd: "vhdl",
  vhdl: "vhdl",
  wat: "webassembly",
  sol: "solidity",
  vala: "vala",
  odin: "odin",
  ha: "hare",
  jl: "julia",
  ex: "elixir",
  exs: "elixir",
  erl: "erlang",
  escript: "erlang",
  tcl: "tcl",
  rkt: "racket",
  scm: "scheme",
  ss: "scheme",
  m: "octave",
  pro: "prolog",
  prolog: "prolog",
  ps1: "powershell",
  awk: "awk",
  raku: "raku",
  p6: "raku",
  lisp: "commonlisp",
  lsp: "commonlisp",
  cl: "commonlisp",
  coffee: "coffeescript",
  nu: "nushell",
};

function inferLanguageFromExtension(extension: string | undefined): string | null {
  return extension ? RUN_LANGUAGE_BY_EXTENSION[extension] ?? null : null;
}

async function runFile() {
  if (sourceControlBusy) return;
  // F5 continues a live debug session (VS Code convention); run normally otherwise.
  if (debugModule?.isDebugging()) {
    void debugModule.continueDebug();
    return;
  }
  const selectedLanguage = ($("run-language") as HTMLSelectElement).value;
  const fileName = fileNameFromPath(currentPath ?? suggestedName ?? "");
  const extension = fileName.split(".").pop()?.toLowerCase();
  if (extension === "html" || extension === "htm") {
    // HTML runs in Live Studio instead of the Output channel. Hide the bottom
    // workspace so Run shows only the preview pane, never the Output panel.
    showPanel(false);
    previewHtml();
    return;
  }
  if (extension === "css") {
    showPanel(true);
    showTab("output");
    $("output").textContent = "";
    appendOut("CSS cannot run by itself. Add it to an HTML file's <style> block and tap Preview.\n", "err");
    return;
  }
  const dataExtensions = ["json", "jsonc", "xml", "yaml", "yml", "toml", "ini", "md", "txt", "log", "csv"];
  if (dataExtensions.includes(extension ?? "") && (selectedLanguage === "auto" || !selectedLanguage)) {
    showPanel(true);
    showTab("output");
    $("output").textContent = "";
    appendOut(
      `${(extension ?? "This").toUpperCase()} is a data file, not runnable source. Open a source file or choose a run language.\n`,
      "err"
    );
    return;
  }
  const inferredLanguage = inferLanguageFromExtension(extension);
  const language =
    selectedLanguage === "auto"
      ? inferredLanguage ?? (fileName ? null : "python")
      : selectedLanguage;

  showPanel(true);
  showTab("output");
  $("output").textContent = "";
  const t0 = performance.now();

  if (android) {
    const androidLanguages = new Set(["python", "javascript", "c", "cpp", "java"]);
    if (!language || !androidLanguages.has(language)) {
      appendOut("Choose a run language, or use a file with a .py, .js, .c, .cpp, or .java extension. The Termux runner supports Python, JavaScript, C, C++, and Java only. Use Preview for HTML.\n", "err");
      return;
    }
    appendOut("Running locally with Termux...\n", "dim");
    try {
      const result = await invoke<RunResult>("plugin:runner|run_android_code", {
        language,
        source: view.state.doc.toString(),
      });
      if (result.stdout) appendOut(result.stdout);
      if (result.stderr) appendOut(result.stderr, "err");
      const ms = Math.round(performance.now() - t0);
      appendOut(
        "\n— " + result.language + " finished with exit code " + result.code + " in " + ms + " ms\n",
        result.code === 0 ? "ok" : "err"
      );
      appendDebug(`— ${result.language} finished with exit code ${result.code} in ${ms} ms\n`, result.code === 0 ? "ok" : "err");
      setRunProblemRows([]);
      if (result.code !== 0) {
        reportRunFailure(result.stderr, result.stdout, "Run", `Program exited with code ${result.code}`);
      }
    } catch (e) {
      appendOut("Run failed: " + String(e) + "\n", "err");
      appendDebug(`— run failed: ${String(e)}\n`, "err");
      setRunProblemRows([genericProblemRow(String(e), "Run")]);
    }
    return;
  }
  // Re-Run means restart: terminate the previous process (whole process
  // group) instead of orphaning it. Its late events are filtered by run id.
  if (activeRunId) {
    const previousRunId = activeRunId;
    activeRunId = null;
    setRunInputVisible(false);
    void invoke("run_stop", { id: previousRunId }).catch(() => {});
  }
  clearActiveRunListener();
  activeRunStdout = "";
  activeRunStderr = "";
  setRunProblemRows([]);
  activeRunId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  activeRunStartedAt = performance.now();
  activeRunLanguage = language ?? "Program";
  activeRunUnlisten = await listen<RunEvent>("talos://run-event", (event) => {
    handleRunEvent(event.payload);
  });
  setRunInputVisible(true);
  const args = runArguments();
  try {
    if (currentPath) {
      if (dirty) await saveFile();
      appendOut("Running " + currentPath + (args ? ` ${args}` : "") + " ...\n", "dim");
      await invoke("run_file_interactive", { id: activeRunId, path: currentPath, args, env: launchEnv(), cwd: launchCwd() });
    } else {
      appendOut("Running the current editor contents" + (args ? ` ${args}` : "") + "...\n", "dim");
      await invoke("run_source_interactive", {
        id: activeRunId,
        source: view.state.doc.toString(),
        languageId: language,
        fileName: suggestedName ?? null,
        args,
        env: launchEnv(),
        cwd: launchCwd(),
      });
    }
    ($("run-input") as HTMLInputElement).focus();
  } catch (e) {
    appendOut("Run failed: " + String(e) + "\n", "err");
    activeRunId = null;
    setRunInputVisible(false);
    clearActiveRunListener();
  }
}

async function buildFile() {
  if (sourceControlBusy) return;
  const selectedLanguage = ($("run-language") as HTMLSelectElement).value;
  const fileName = fileNameFromPath(currentPath ?? suggestedName ?? "");
  const extension = fileName.split(".").pop()?.toLowerCase();
  showPanel(true);
  showTab("build");
  $("build-output").textContent = "";
  setBuildStatus("Building…", "");
  setRunProblemRows([]);

  if (extension === "html" || extension === "htm" || extension === "css") {
    appendBuild("HTML and CSS have no build step in Talos. Use Preview to render HTML.\n", "dim");
    setBuildStatus("Nothing to build", "");
    return;
  }
  const dataExtensions = ["json", "jsonc", "xml", "yaml", "yml", "toml", "ini", "md", "txt", "log", "csv"];
  if (dataExtensions.includes(extension ?? "") && (selectedLanguage === "auto" || !selectedLanguage)) {
    appendBuild(`${(extension ?? "This").toUpperCase()} is a data file, not buildable source.\n`, "err");
    setBuildStatus("Nothing to build", "");
    return;
  }
  if (android) {
    appendBuild(
      "Build is available in desktop Talos. Termux compiles C, C++, and Java automatically when you Run.\n",
      "dim"
    );
    setBuildStatus("Desktop only", "");
    return;
  }

  const inferredLanguage = inferLanguageFromExtension(extension);
  const language = selectedLanguage === "auto"
    ? inferredLanguage ?? (fileName ? null : "python")
    : selectedLanguage;
  try {
    if (currentPath) {
      if (dirty) await saveFile();
      appendBuild(`Building ${currentPath}...\n`, "dim");
      finishBuild(await invoke<RunResult>("build_file", { path: currentPath }));
    } else {
      appendBuild("Building the current editor contents...\n", "dim");
      finishBuild(await invoke<RunResult>("build_source", {
        source: view.state.doc.toString(),
        languageId: language,
        fileName: suggestedName ?? null,
      }));
    }
  } catch (e) {
    appendBuild("Build failed: " + String(e) + "\n", "err");
    setBuildStatus("Build failed", "error");
    appendDebug(`— build failed: ${String(e)}\n`, "err");
    setRunProblemRows([genericProblemRow(String(e), "Build")]);
    void errorChronicle.recordBuildFailure({
      language: language ?? "Program",
      path: currentPath ?? breadcrumbPath ?? null,
      exitCode: null,
      message: String(e),
      stderr: String(e),
      stdout: null,
    });
  }
}

async function guard(fn: () => Promise<void>) {
  try {
    say("");
    await fn();
  } catch (e) {
    say(String(e));
  }
}

async function openNewWindow(initialPath: string | null = null, workspacePath: string | null = null) {
  if (await isAndroid()) throw new Error("Additional windows are available in Talos Crest desktop.");
  await invoke<string>("create_window", { initialPath, workspacePath });
}

async function openFolderInNewWindow() {
  const picked = await open({ multiple: false, directory: true });
  if (typeof picked === "string") await openNewWindow(null, picked);
}

async function openFileInNewWindow() {
  const picked = await open({ multiple: false, directory: false });
  if (typeof picked === "string") await openNewWindow(picked);
}

async function openCurrentWorkspaceInNewWindow() {
  const workspace = getWindowValue("talos.workspace-root");
  if (workspace) {
    await openNewWindow(null, workspace);
    return;
  }
  await openFolderInNewWindow();
}

async function showWindowSwitcher() {
  const dialog = $("window-dialog") as HTMLDialogElement;
  const list = $("window-list");
  list.textContent = "";
  const windows = await getAllWebviewWindows();
  for (const nativeWindow of windows) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "workspace-result";
    const title = await nativeWindow.title().catch(() => nativeWindow.label);
    const name = document.createElement("span");
    name.className = "workspace-result-name";
    name.textContent = title;
    const label = document.createElement("span");
    label.className = "workspace-result-path";
    label.textContent = nativeWindow.label;
    button.append(name, label);
    button.addEventListener("click", () => {
      dialog.close();
      void nativeWindow.setFocus().catch((error: unknown) => say(`Could not focus window: ${String(error)}`));
    });
    list.appendChild(button);
  }
  if (!windows.length) {
    const status = document.createElement("div");
    status.className = "workspace-dialog-status";
    status.textContent = "No Talos windows are open.";
    list.appendChild(status);
  }
  if (!dialog.open) dialog.showModal();
}

async function checkExternalFileRevision(tab: EditorTab | null = activeTab) {
  if (!tab?.path || android || !tab.revision) return;
  const snapshot = await readFileSnapshot(tab.path);
  if (snapshot?.revision !== tab.revision) {
    say(snapshot
      ? `${tab.path} changed outside this editor. Saving will ask before replacing newer contents.`
      : `${tab.path} was removed outside this editor.`);
  }
}

// A close request must always finish. Cleanup is best-effort, the in-progress
// flag is always released, and a watchdog can terminate the process if the
// webview itself refuses to go away.
const CLOSE_WATCHDOG_MS = 3000;
let closeInProgress = false;

function emergencyExit(): void {
  void invoke("force_quit").catch(() => {
    // No renderer-side recovery is left if the backend cannot be reached.
  });
}

function cancelBackendCloseWatchdog(): void {
  void invoke("cancel_close_watchdog").catch(() => {
    // The backend fallback is best-effort; the renderer watchdog still applies.
  });
}

// The backend watchdog is armed before this renderer sees the close request.
// Refreshing it while the close flow is active removes any ordering race and
// keeps a user thinking in the save dialog from being force-closed.
let closeWatchdogKeepalive = 0;

function startCloseWatchdogKeepalive(): void {
  if (closeWatchdogKeepalive) return;
  closeWatchdogKeepalive = window.setInterval(cancelBackendCloseWatchdog, 1000);
}

function stopCloseWatchdogKeepalive(): void {
  if (!closeWatchdogKeepalive) return;
  window.clearInterval(closeWatchdogKeepalive);
  closeWatchdogKeepalive = 0;
}

async function destroyCurrentWindow(): Promise<void> {
  const watchdog = window.setTimeout(emergencyExit, CLOSE_WATCHDOG_MS);
  try {
    await getCurrentWindow().destroy();
  } catch (error) {
    emergencyExit();
    throw error;
  } finally {
    window.clearTimeout(watchdog);
  }
}

async function finishWindowClose(discardUnsaved = false) {
  if (discardUnsaved) {
    for (const tab of editorTabs) {
      if (tab.dirty) {
        tab.dirty = false;
        tab.savedDoc = tab.state.doc;
      }
    }
  }
  try {
    persistEditorTabs();
  } catch (error) {
    say(`Could not save the editor session: ${String(error)}`);
  }
  try {
    await invoke("stop_project_watch");
  } catch (error) {
    say(`Could not stop the project watcher: ${String(error)}`);
  }
  await destroyCurrentWindow();
}

async function handleWindowCloseRequest(event: { preventDefault: () => void }) {
  event.preventDefault();
  // The renderer is responsive, so the backend-only fallback is no longer
  // needed. Cancel it before any save prompt can wait on the user.
  cancelBackendCloseWatchdog();
  if (closeInProgress) return;
  closeInProgress = true;
  startCloseWatchdogKeepalive();

  try {
    if (!editorTabs.some((tab) => tab.dirty)) {
      await finishWindowClose();
      return;
    }

    const dirtyCount = editorTabs.filter((tab) => tab.dirty).length;
    let choice: "save" | "discard" | "cancel" = "cancel";
    try {
      choice = await askUnsavedChanges(
        `Save changes in ${dirtyCount} open document${dirtyCount === 1 ? "" : "s"} before closing this window?`,
      );
    } catch (error) {
      // A broken modal must never trap the window. Nothing is silently
      // discarded: the message tells the user what happened.
      say(`Could not show the save dialog; closing without saving: ${String(error)}`);
      choice = "discard";
    }
    if (choice === "cancel") return;
    if (choice === "discard") {
      await finishWindowClose(true);
      return;
    }

    const activeId = activeTab?.id;
    try {
      for (const tab of [...editorTabs]) {
        if (!tab.dirty) continue;
        activateEditorTab(tab);
        await saveFile();
        if (tab.dirty) {
          say(`Could not save ${fileNameFromPath(tab.path ?? tab.suggestedName ?? "Working file")}. Close cancelled; no changes were discarded.`);
          return;
        }
      }
    } finally {
      if (activeId !== undefined) {
        const previous = editorTabs.find((item) => item.id === activeId);
        if (previous) activateEditorTab(previous);
      }
    }
    await finishWindowClose();
  } catch (error) {
    say(`Could not close the window cleanly: ${String(error)}`);
    await destroyCurrentWindow().catch(() => emergencyExit());
  } finally {
    // Release the guard on every path, including errors. A later close request
    // is therefore never ignored because an earlier one failed.
    closeInProgress = false;
    stopCloseWatchdogKeepalive();
    cancelBackendCloseWatchdog();
  }
}

// ---------- Editor ----------
let lspChangeTimer = 0;

let lastLspDoc: Text | null = null;

function scheduleLspSync() {
  if (lspChangeTimer) window.clearTimeout(lspChangeTimer);
  lspChangeTimer = window.setTimeout(() => {
    lspChangeTimer = 0;
    if (!activeTab?.path) return;
    const doc = view.state.doc;
    // CodeMirror doc objects are immutable: same reference means the
    // server already has this exact text (e.g. timer reset by a
    // selection-only update), so skip the full-text resend.
    if (doc === lastLspDoc) return;
    lastLspDoc = doc;
    lspDocumentChanged(doc.toString());
  }, 250);
}

async function syncLanguageIntelligence(path: string | null): Promise<void> {
  const target = activeTab;
  const root = getWindowValue("talos.workspace-root");
  const text = view.state.doc.toString();
  try {
    await lspActivate(path, text, root);
  } catch (error) {
    // Missing/unavailable servers are normal; local diagnostics remain active.
    console.warn("Language intelligence unavailable:", error);
  }
  if (activeTab !== target) return;
  refreshDiagnosticsAvailability();
  forceLinting(view);
}

function refreshDiagnosticsAvailability(): void {
  // The Problems panel owns the empty-state explanation; keep it honest when
  // server availability changes without changing the active document.
  if (!$("panel").classList.contains("hidden") && !$("problems").classList.contains("hidden")) {
    renderProblems(problemRows);
  }
}

function extraDiagnostics(state: EditorState): readonly Diagnostic[] {
  return [...lspDiagnosticsForActive(), ...sentinelDiagnosticsForState(state, currentPath)];
}

async function openDefinitionAt(path: string, position: LspPosition): Promise<void> {
  await openAny(path);
  const lineNumber = Math.max(1, position.line + 1);
  const line = view.state.doc.line(Math.min(lineNumber, view.state.doc.lines));
  const anchor = Math.min(line.from + Math.max(0, position.character), line.to);
  view.dispatch({ selection: { anchor }, scrollIntoView: true, effects: EditorView.scrollIntoView(anchor, { y: "center" }) });
  view.focus();
}

const FORMATTER_EXTENSION_BY_LANGUAGE: Record<string, string> = {
  python: "py",
  javascript: "js",
  typescript: "ts",
  rust: "rs",
  go: "go",
  c: "c",
  "c++": "cpp",
  java: "java",
  "c#": "cs",
  shell: "sh",
  json: "json",
  css: "css",
  html: "html",
  markdown: "md",
  yaml: "yaml",
  lua: "lua",
};

/** Tab expands an Emmet abbreviation before the cursor (HTML/CSS files
 *  only). Returns false — plain Tab indentation — when there is nothing
 *  to expand, so code files keep their usual Tab behaviour. */
function expandEmmetAtCursor(editorView: EditorView): boolean {
  const filename = (currentPath ?? suggestedName ?? "").toLowerCase();
  const language = currentLanguageName.trim().toLowerCase();
  const isMarkup =
    /\.(html|htm|css|scss|less|vue)$/.test(filename) ||
    ["html", "css", "scss", "less"].includes(language);
  if (!isMarkup) return false;
  const pos = editorView.state.selection.main.head;
  const before = editorView.state.doc.sliceString(Math.max(0, pos - 200), pos);
  const found = abbreviationBeforeCursor(before);
  if (!found) return false;
  const expanded = expandAbbreviation(found.abbreviation);
  if (!expanded) return false;
  const from = pos - found.abbreviation.length;
  editorView.dispatch({
    changes: { from, to: pos, insert: expanded },
    selection: { anchor: from + expanded.length },
  });
  return true;
}

async function formatCurrentDocument(): Promise<boolean> {
  if (lspIsActive()) {
    const applied = await lspFormatDocument(view);
    if (applied) {
      scheduleLspSync();
      say("Document formatted by language server.");
      return true;
    }
  }
  const filename = currentPath ?? suggestedName ?? "";
  let extension = filename.includes(".") ? filename.split(".").pop()!.toLowerCase() : "";
  if (!extension) {
    extension = FORMATTER_EXTENSION_BY_LANGUAGE[currentLanguageName.trim().toLowerCase()] ?? "";
  }
  if (!extension) {
    say("Save the file first so Talos knows which formatter to use.");
    return false;
  }
  try {
    const text = view.state.doc.toString();
    const formatted = await invoke<string>("format_document_text", { extension, text });
    if (formatted === text) {
      say("Already formatted.");
      return true;
    }
    const selection = view.state.selection.main;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: formatted },
      selection: {
        anchor: Math.min(selection.anchor, formatted.length),
        head: Math.min(selection.head, formatted.length),
      },
    });
    say("Document formatted.");
    return true;
  } catch (error) {
    say(String(error));
    return false;
  }
}

async function goToDefinitionAtCursor(): Promise<void> {
  await lspGoToDefinition(view);
}

function showReferencesDialog(locations: LspLocation[]): void {
  const dialog = $("references-dialog") as HTMLDialogElement;
  const status = $("references-status");
  const list = $("references-results");
  list.replaceChildren();
  status.textContent = locations.length === 1 ? "1 reference." : `${locations.length} references.`;
  for (const location of locations) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "workspace-result";
    button.role = "option";
    const name = location.path.split(/[\\/]/).pop() ?? location.path;
    const line = location.range.start.line + 1;
    const column = location.range.start.character + 1;
    button.textContent = `${name}:${line}:${column} — ${location.path}`;
    button.title = location.path;
    button.addEventListener("click", () => {
      dialog.close();
      void guard(() => openDefinitionAt(location.path, location.range.start));
    });
    list.appendChild(button);
  }
  if (!dialog.open) dialog.showModal();
}

let workspaceSymbolRows: LspWorkspaceSymbol[] = [];
let workspaceSymbolActive = 0;
let workspaceSymbolStatus = "";
let workspaceSymbolGeneration = 0;
let workspaceSymbolTimer = 0;

function renderWorkspaceSymbols(): void {
  const list = $("workspace-symbols-results");
  const status = $("workspace-symbols-status");
  status.textContent = workspaceSymbolStatus;
  list.replaceChildren();
  workspaceSymbolRows.forEach((symbol, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "workspace-result" + (index === workspaceSymbolActive ? " active" : "");
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", String(index === workspaceSymbolActive));
    const line = symbol.range.start.line + 1;
    button.textContent = `${symbol.name} — ${symbol.kind} · ${symbol.path}:${line}`;
    button.title = `${symbol.path}:${line}`;
    button.addEventListener("click", () => void activateWorkspaceSymbol(index));
    list.appendChild(button);
  });
}

async function activateWorkspaceSymbol(index: number): Promise<void> {
  const symbol = workspaceSymbolRows[index];
  if (!symbol) return;
  ($("workspace-symbols-dialog") as HTMLDialogElement).close();
  await openDefinitionAt(symbol.path, symbol.range.start);
}

async function queryWorkspaceSymbols(query: string): Promise<void> {
  const generation = ++workspaceSymbolGeneration;
  if (query.trim().length < 2) {
    workspaceSymbolRows = [];
    workspaceSymbolActive = 0;
    workspaceSymbolStatus = "Type at least 2 characters to search the whole project.";
    renderWorkspaceSymbols();
    return;
  }
  workspaceSymbolStatus = "Searching…";
  renderWorkspaceSymbols();
  const results = await lspWorkspaceSymbols(query.trim());
  if (generation !== workspaceSymbolGeneration) return;
  workspaceSymbolRows = results;
  workspaceSymbolActive = 0;
  workspaceSymbolStatus = results.length
    ? `${results.length} symbol${results.length === 1 ? "" : "s"} matching “${query.trim()}” — ↑↓ to move, Enter to open.`
    : `No symbols matching “${query.trim()}”.`;
  renderWorkspaceSymbols();
}

function openWorkspaceSymbols(): void {
  if (!lspIsActive()) {
    say("Workspace symbol search needs a language server — open a supported file first.");
    return;
  }
  if (!lspWorkspaceSymbolsAvailable()) {
    say("The active language server does not offer workspace symbols for this file. (Ctrl+Shift+O still searches this file.)");
    return;
  }
  const dialog = $("workspace-symbols-dialog") as HTMLDialogElement;
  const input = $("workspace-symbols-query") as HTMLInputElement;
  input.value = "";
  workspaceSymbolRows = [];
  workspaceSymbolActive = 0;
  workspaceSymbolStatus = "Type at least 2 characters to search the whole project.";
  renderWorkspaceSymbols();
  if (!dialog.open) dialog.showModal();
  input.focus();
}

async function findReferencesAtCursor(): Promise<void> {
  const locations = await lspFindReferences(view);
  if (!locations.length) return;
  // If only one result and it's in the current file, just jump.
  const activePath = currentPath;
  if (locations.length === 1 && activePath && sameWorkspaceRoot(locations[0].path, activePath)) {
    await openDefinitionAt(locations[0].path, locations[0].range.start);
    return;
  }
  showReferencesDialog(locations);
}

function promptForText(title: string, message: string, value: string): Promise<string | null> {
  const dialog = $("shell-prompt-dialog") as HTMLDialogElement;
  const form = $("shell-prompt-form") as HTMLFormElement;
  const titleEl = $("shell-prompt-title");
  const messageEl = $("shell-prompt-message");
  const input = $("shell-prompt-input") as HTMLInputElement;
  titleEl.textContent = title;
  messageEl.textContent = message;
  input.value = value;
  input.placeholder = value || "Value";
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: string | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };
    const cleanup = () => {
      dialog.removeEventListener("close", onClose);
      form.removeEventListener("submit", onSubmit);
      cancel.removeEventListener("click", onCancel);
    };
    const onCancel = () => {
      dialog.close();
      finish(null);
    };
    const onSubmit = (event: Event) => {
      event.preventDefault();
      const next = input.value.trim();
      dialog.close();
      finish(next || null);
    };
    const onClose = () => finish(null);
    const cancel = $("shell-prompt-cancel");
    cancel.addEventListener("click", onCancel, { once: true });
    form.addEventListener("submit", onSubmit, { once: true });
    dialog.addEventListener("close", onClose, { once: true });
    if (!dialog.open) dialog.showModal();
    input.focus();
    input.select();
  });
}

async function renameSymbolAtCursor(): Promise<void> {
  if (!lspIsActive()) {
    say("Rename is available only when a language server advertises it for this file.");
    return;
  }
  const word = view.state.wordAt(view.state.selection.main.head);
  const current = word ? view.state.sliceDoc(word.from, word.to) : "";
  const newName = await promptForText("Rename Symbol", "Enter the new symbol name.", current);
  if (!newName || newName === current) return;
  const changes = await lspRenameSymbol(view, newName);
  if (!changes) return;
  const result = applyLspEditChanges(changes);
  if (result.otherFiles > 0) {
    say(
      `Renamed in the active file. ${result.otherFiles} other file(s) also contain edits; cross-file apply is not automatic yet.`,
    );
  } else {
    say(`Renamed symbol to "${newName}".`);
  }
}

/**
 * Applies the current-file portion of a server WorkspaceEdit. Cross-file
 * edits are reported, not applied (same limitation rename has always had).
 */
function applyLspEditChanges(
  changes: { path: string; edits: { range: LspRange; newText: string }[] }[],
): { applied: boolean; otherFiles: number } {
  const activePath = currentPath;
  const currentFileChange = activePath
    ? changes.find((entry) => sameWorkspaceRoot(entry.path, activePath))
    : null;
  const otherFiles = changes.filter(
    (entry) => !currentFileChange || !sameWorkspaceRoot(entry.path, currentFileChange.path),
  );
  if (currentFileChange) {
    const doc = view.state.doc;
    const mapped = currentFileChange.edits
      .map((edit) => ({
        from: lspPositionToOffset(doc, edit.range.start),
        to: lspPositionToOffset(doc, edit.range.end),
        insert: edit.newText,
      }))
      .sort((left, right) => right.from - left.from);
    view.dispatch({ changes: mapped });
    scheduleLspSync();
  }
  return { applied: Boolean(currentFileChange), otherFiles: otherFiles.length };
}

async function applyCodeAction(action: LspCodeAction): Promise<void> {
  const dialog = $("code-actions-dialog") as HTMLDialogElement;
  if (dialog.open) dialog.close();
  if (action.edit?.length) {
    const result = applyLspEditChanges(action.edit);
    say(result.otherFiles > 0
      ? `Applied “${action.title}”. ${result.otherFiles} other file(s) were not edited (cross-file apply is not automatic yet).`
      : `Applied “${action.title}”.`);
    return;
  }
  if (action.command) {
    const result = await lspExecuteCommand(action.command.command, action.command.arguments);
    const edits = normalizeWorkspaceEdit(result);
    if (edits.length) {
      const applied = applyLspEditChanges(edits);
      say(applied.otherFiles > 0
        ? `Applied “${action.title}”. ${applied.otherFiles} other file(s) were not edited (cross-file apply is not automatic yet).`
        : `Applied “${action.title}”.`);
    } else {
      say(`Ran “${action.title}”.`);
    }
  }
}

async function showCodeActions(): Promise<void> {
  if (!lspIsActive()) {
    say("Quick fix needs a language server — open a supported file first.");
    return;
  }
  if (!lspCodeActionsAvailable()) {
    say("The active language server offers no quick fixes here.");
    return;
  }
  const actions = await lspCodeActions(view);
  const dialog = $("code-actions-dialog") as HTMLDialogElement;
  const status = $("code-actions-status");
  const list = $("code-actions-results");
  list.replaceChildren();
  if (!actions.length) {
    say("No quick fixes available at the cursor.");
    return;
  }
  status.textContent = `${actions.length} action${actions.length === 1 ? "" : "s"} available.`;
  for (const action of actions) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "workspace-result";
    const kindLabel = action.kind.replace(/^quickfix.*/, "Quick fix").replace(/^refactor.*/, "Refactor").replace(/^source.*/, "Source");
    button.textContent = action.kind ? `${action.title} — ${kindLabel}` : action.title;
    button.title = action.title;
    button.addEventListener("click", () => void guard(() => applyCodeAction(action)));
    list.appendChild(button);
  }
  if (!dialog.open) dialog.showModal();
}

// Snippet packs are installed from the extension market and offered while
// typing alongside LSP, built-in, and document-word candidates.
function snippetCompletionSource(context: CompletionContext): CompletionResult | null {
  const word = context.matchBefore(/[\w!#$@-]*/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  const candidates = new Set<string>();
  if (currentLanguageName) candidates.add(currentLanguageName.trim().toLowerCase());
  const filename = currentPath ?? suggestedName ?? "";
  const dot = filename.lastIndexOf(".");
  if (dot >= 0 && dot < filename.length - 1) {
    candidates.add(filename.slice(dot + 1).toLowerCase());
  }
  const options = installedSnippets()
    .filter((snippet) =>
      !snippet.languages?.length ||
      snippet.languages.some((language) => candidates.has(language.trim().toLowerCase()))
    )
    .map((snippet) =>
      snippetCompletion(snippet.body, {
        label: snippet.label?.trim() || snippet.prefix,
        detail: snippet.description?.trim() || undefined,
        type: "snippet",
      })
    );
  if (!options.length) return null;
  return { from: word.from, options, validFor: /^[\w!#$@-]*$/ };
}

async function editorCompletionSource(context: CompletionContext): Promise<CompletionResult | null> {
  const match = context.matchBefore(/[\w$#@!-]*$/);
  if (!match || (match.from === match.to && !context.explicit)) return null;
  const prefix = context.state.doc.sliceString(match.from, match.to);
  const [server] = await Promise.all([lspComplete(context).catch(() => null)]);

  const seen = new Set<string>();
  const options: Completion[] = [];
  const add = (candidates: readonly Completion[] | undefined) => {
    for (const candidate of candidates ?? []) {
      if (seen.has(candidate.label)) continue;
      seen.add(candidate.label);
      options.push(candidate);
    }
  };
  add(server?.options);
  add(snippetCompletionSource(context)?.options);
  add(builtinCompletionsFor(currentLanguageName));
  const windowStart = Math.max(0, context.pos - 12_000);
  const windowEnd = Math.min(context.state.doc.length, context.pos + 12_000);
  add(wordCompletionOptions(context.state.doc.sliceString(windowStart, windowEnd), prefix));
  if (!options.length) return null;
  return { from: match.from, options, validFor: /^[\w$#@!-]*$/ };
}

// A trimmed copy of CodeMirror's basicSetup with typing-oriented tuning.
// Completion activates while typing; Tab accepts the highlighted candidate
// (see the Prec.highest Tab binding in createEditorState).
const editorSetup = [
  lineNumbers(),
  highlightActiveLineGutter(),
  highlightSpecialChars(),
  history(),
  foldGutter(),
  drawSelection(),
  dropCursor(),
  EditorState.allowMultipleSelections.of(true),
  indentOnInput(),
  syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
  bracketMatching(),
  closeBrackets(),
  autocompletion({
    activateOnTyping: true,
    override: [editorCompletionSource],
    maxRenderedOptions: 80,
  }),
  rectangularSelection(),
  crosshairCursor(),
  highlightActiveLine(),
  highlightSelectionMatches(),
  // WebKit's spellchecker/autocorrect add input latency and are not useful for
  // source code, so keep the platform from attaching them to the editor.
  EditorView.contentAttributes.of({
    spellcheck: "false",
    autocorrect: "off",
    autocapitalize: "off",
    translate: "no",
  }),
  keymap.of([
    ...closeBracketsKeymap,
    ...defaultKeymap,
    ...searchKeymap,
    ...historyKeymap,
    ...foldKeymap,
    ...completionKeymap,
    ...lintKeymap,
  ]),
];

// ---------- Debugger (Python DAP) ----------
type DebugModule = typeof import("./debug");
let debugModule: DebugModule | null = null;

const breakpointLines = new Map<string, Set<number>>();
const breakpointVerified = new Map<string, Set<number>>();

function loadBreakpoints(): void {
  try {
    const parsed: unknown = JSON.parse(getWindowValue("talos.debug-breakpoints") ?? "{}");
    if (!parsed || typeof parsed !== "object") return;
    for (const [path, lines] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(lines)) {
        breakpointLines.set(path, new Set(lines.filter((n): n is number => typeof n === "number" && n > 0)));
      }
    }
  } catch {
    // Corrupt breakpoint storage resets to empty rather than blocking startup.
  }
}

function persistBreakpoints(): void {
  setWindowValue("talos.debug-breakpoints", JSON.stringify(
    Object.fromEntries([...breakpointLines].map(([path, set]) => [path, [...set].sort((a, b) => a - b)])),
  ));
}

loadBreakpoints();

class BreakpointMarker extends GutterMarker {
  constructor(private readonly verified: boolean) {
    super();
  }
  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = this.verified ? "talos-breakpoint" : "talos-breakpoint unverified";
    span.textContent = "●";
    return span;
  }
}

class BreakpointSpacer extends GutterMarker {
  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "talos-breakpoint-spacer";
    return span;
  }
}

const setBreakpointLinesEffect = StateEffect.define<{ lines: readonly number[]; verified: ReadonlySet<number> }>();

const breakpointField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(value, tr) {
    let next = value.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setBreakpointLinesEffect)) continue;
      const { lines, verified } = effect.value;
      const ranges = [...lines]
        .filter((line) => line >= 1 && line <= tr.state.doc.lines)
        .sort((a, b) => a - b)
        .map((line) => new BreakpointMarker(verified.has(line)).range(tr.state.doc.line(line).from, tr.state.doc.line(line).from));
      next = RangeSet.of(ranges);
    }
    return next;
  },
});

const setDebugLineEffect = StateEffect.define<number | null>();
const debugLineDeco = Decoration.line({ class: "talos-debug-line" });
const debugLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    let next = value.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setDebugLineEffect)) continue;
      if (!effect.value) {
        next = Decoration.none;
      } else {
        const line = Math.max(1, Math.min(tr.state.doc.lines, effect.value));
        next = Decoration.set([debugLineDeco.range(tr.state.doc.line(line).from)]);
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const breakpointGutter = gutter({
  class: "talos-breakpoint-gutter",
  markers: (v) => v.state.field(breakpointField),
  initialSpacer: () => new BreakpointSpacer(),
});

const breakpointClickHandler = EditorView.domEventHandlers({
  mousedown: (event, targetView) => {
    if (targetView !== view) return false;
    const gutterEl = event.target instanceof HTMLElement
      ? event.target.closest(".talos-breakpoint-gutter")
      : null;
    if (!gutterEl) return false;
    const pos = targetView.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos === null) return false;
    toggleBreakpointAt(targetView, targetView.state.doc.lineAt(pos).number);
    return true;
  },
});

function refreshBreakpointDecorations(targetView: EditorView = view): void {
  if (targetView !== view || !currentPath) return;
  const lines = [...(breakpointLines.get(currentPath) ?? [])].sort((a, b) => a - b);
  const verified = breakpointVerified.get(currentPath) ?? new Set<number>();
  targetView.dispatch({ effects: setBreakpointLinesEffect.of({ lines, verified }) });
}

function toggleBreakpointAt(targetView: EditorView, line: number): void {
  if (targetView !== view || !currentPath) {
    say("Save the file first to set breakpoints.");
    return;
  }
  const path = currentPath;
  const set = breakpointLines.get(path) ?? new Set<number>();
  const hadBreakpoint = set.has(line);
  if (hadBreakpoint) set.delete(line);
  else set.add(line);
  say(hadBreakpoint ? `Breakpoint removed (line ${line}).` : `Breakpoint set (line ${line}).`);
  if (set.size) breakpointLines.set(path, set);
  else breakpointLines.delete(path);
  breakpointVerified.get(path)?.delete(line);
  persistBreakpoints();
  refreshBreakpointDecorations(targetView);
  if (debugModule?.isDebugging()) void debugModule.syncBreakpointsForFile(path);
}

function updateDebugToolbar(state: "none" | "running" | "stopped"): void {
  const bar = $("debug-toolbar");
  bar.classList.toggle("hidden", state === "none");
  $("debug-state-label").textContent = state === "running" ? "Running" : state === "stopped" ? "Stopped" : "";
  $("debug-status").textContent = state === "running" ? "Running…" : state === "stopped" ? "Stopped at breakpoint" : "No session yet";
  const stopped = state === "stopped";
  for (const id of ["dbg-continue", "dbg-step-over", "dbg-step-in", "dbg-step-out"]) {
    ($(id) as HTMLButtonElement).disabled = !stopped;
  }
  ($("dbg-stop") as HTMLButtonElement).disabled = state === "none";
}

async function ensureDebugModule(): Promise<DebugModule | null> {
  if (debugModule) return debugModule;
  try {
    debugModule = await import("./debug");
    return debugModule;
  } catch (error) {
    say(`Debugger unavailable: ${String(error)}`);
    return null;
  }
}

async function debugStep(action: "continue" | "next" | "stepIn" | "stepOut" | "stop"): Promise<void> {
  const mod = await ensureDebugModule();
  if (!mod?.isDebugging()) {
    say("No debug session is running.");
    return;
  }
  if (action === "stop") await mod.stopDebugSession();
  else if (action === "continue") await mod.continueDebug();
  else if (action === "next") await mod.stepOverDebug();
  else if (action === "stepIn") await mod.stepInDebug();
  else await mod.stepOutDebug();
}

async function validateExtensionManifest(): Promise<void> {
  try {
    const result = await invoke<{ id: string; kind: string; version: string; requiredPermissions: string[] }>(
      "ext_validate_manifest",
      { text: view.state.doc.toString() },
    );
    say(`Extension OK: ${result.id} (${result.kind} v${result.version})${result.requiredPermissions.length ? ` — needs permission: ${result.requiredPermissions.join(", ")}` : ""}`);
  } catch (error) {
    say(`Extension invalid: ${String(error)}`);
  }
}

async function startPythonDebug(): Promise<void> {
  if (!currentPath) {
    say("Debugging needs a saved file — open a Python or JavaScript/TypeScript file first.");
    return;
  }
  const isPython = /\.py$/i.test(currentPath);
  const isNodeScript = /\.(?:mjs|cjs|js|ts|tsx)$/i.test(currentPath);
  if (!isPython && !isNodeScript) {
    say("The debugger supports Python and JavaScript/TypeScript files — open one of those first.");
    return;
  }
  const mod = await ensureDebugModule();
  if (!mod) return;
  showPanel(true);
  showTab("debug");
  const argsText = ($("run-args") as HTMLInputElement).value.trim();
  const debugHost: Parameters<DebugModule["startPythonDebug"]>[0] = {
      appendOutput: (text, tone) => appendDebug(text, tone ?? ""),
      showLocation: async (path, line, column) => {
        if (!path) {
          view.dispatch({ effects: setDebugLineEffect.of(null) });
          return;
        }
        if (path !== currentPath) {
          await openDefinitionAt(path, { line: Math.max(0, line - 1), character: Math.max(0, column - 1) });
        }
        const doc = view.state.doc;
        const safeLine = Math.max(1, Math.min(doc.lines, line));
        view.dispatch({ effects: setDebugLineEffect.of(safeLine) });
      },
      setState: (state) => updateDebugToolbar(state),
      breakpointsByPath: () =>
        Object.fromEntries([...breakpointLines].map(([path, set]) => [path, [...set].sort((a, b) => a - b)])),
      onBreakpointVerified: (path, line, verified) => {
        const set = breakpointVerified.get(path) ?? new Set<number>();
        if (verified) set.add(line);
        else set.delete(line);
        breakpointVerified.set(path, set);
        if (path === currentPath) refreshBreakpointDecorations(view);
      },
      status: (text) => say(text),
  };
  const debugArgs = argsText ? argsText.split(/\s+/).filter(Boolean) : [];
  const debugCwd = launchCwd() ?? getWindowValue("talos.workspace-root");
  const debugEnv = launchEnv() ?? undefined;
  if (isPython) {
    await mod.startPythonDebug(debugHost, {
      program: currentPath,
      args: debugArgs,
      cwd: debugCwd,
      env: debugEnv,
    });
  } else {
    // TypeScript sources need Node's type stripping (Node >= 22.6);
    // plain JavaScript needs no runtime flags.
    const isTypeScript = /\.tsx?$/i.test(currentPath ?? "");
    await mod.startNodeDebug(debugHost, {
      program: currentPath,
      args: debugArgs,
      cwd: debugCwd,
      env: debugEnv,
      runtimeArgs: isTypeScript ? ["--experimental-strip-types"] : [],
    });
  }
}

function createEditorState(doc: string, previous?: EditorState): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      Prec.highest(keymap.of([
        {
          key: "Tab",
          run: (view) =>
            completionStatus(view.state) === "active"
              ? acceptCompletion(view)
              : expandEmmetAtCursor(view),
        },
      ])),
      Prec.highest(keymap.of(editorShortcutBindings())),
      breakpointGutter,
      editorSetup,
      themeCompartment.of(previous ? themeCompartment.get(previous) ?? oneDark : oneDark),
      wrapCompartment.of(wordWrap ? EditorView.lineWrapping : []),
      lintGutter(),
      breakpointField,
      debugLineField,
      breakpointClickHandler,
      semanticTokensExtension,
      inlayHintsExtension,
      signatureHelpExtension,
      basicLinter(onDiagnostics, extraDiagnostics),
      lspHoverExtension(),
      langCompartment.of(previous ? langCompartment.get(previous) ?? [] : []),
      EditorView.updateListener.of((u) => {
        if (activeTab) activeTab.state = u.state;
        if (u.docChanged) {
          // Only touch the title and tab strip when the dirty flag actually
          // changes. Rebuilding them on every keystroke adds input latency.
          const nextDirty = documentIsDirty(u.state.doc);
          if (nextDirty !== dirty) {
            dirty = nextDirty;
            if (activeTab) activeTab.dirty = dirty;
            refreshTitle();
            syncActiveTabDirty();
          }
          scheduleOutline();
          scheduleHtmlPreviewRefresh();
          scheduleLspSync();
          scheduleSemanticTokens(view);
          scheduleInlayHints(view);
          scheduleSignatureHelp(view);
          syncWelcomeOverlay();
          sessionDocVersion++;
          scheduleChangeVerification();
          scheduleAutosave();
          // Auto-detect language for any tab that still has no mode. This
          // covers pasted code in a working tab and files with unknown
          // extensions, while a manual pick sets languageManual and opts out.
          if (activeTab && !activeTab.languageName && !activeTab.languageManual && u.state.doc.length > 8) {
            scheduleLanguageDetect();
          }
        }
        if (u.docChanged || u.selectionSet) {
          scheduleEditorSessionSave();
          scheduleEditorChrome();
          // Keeps the signature tooltip in sync as the cursor enters or
          // leaves a call; the debounced gate dedupes by position.
          if (u.selectionSet && !u.docChanged) scheduleSignatureHelp(view);
        }
        if (u.viewportChanged) {
          scheduleMinimapDraw();
          scheduleInlayHints(view);
        }
        if (searchPanelOpen(u.state)) {
          const query = getSearchQuery(u.state);
          const key = `${query.search}\0${query.caseSensitive}\0${query.wholeWord}\0${query.regexp}`;
          if (u.docChanged || key !== searchCountKey) scheduleSearchCount();
          searchCountKey = key;
        } else {
          searchCountKey = "";
        }
      }),
    ],
  });
}

let undoDisabled: boolean | null = null;
let redoDisabled: boolean | null = null;

function syncHistoryButtons(state: EditorState) {
  const nextUndo = undoDepth(state) === 0;
  if (nextUndo !== undoDisabled) {
    undoDisabled = nextUndo;
    ($("btn-undo") as HTMLButtonElement).disabled = nextUndo;
  }
  const nextRedo = redoDepth(state) === 0;
  if (nextRedo !== redoDisabled) {
    redoDisabled = nextRedo;
    ($("btn-redo") as HTMLButtonElement).disabled = nextRedo;
  }
}

// Cursor position and undo/redo buttons only need to be correct once per
// frame. Coalescing them keeps fast typing from doing layout work per key.
let chromeFrame = 0;
let chromePosition = "";

function scheduleEditorChrome() {
  if (chromeFrame) return;
  chromeFrame = window.requestAnimationFrame(() => {
    chromeFrame = 0;
    const state = view.state;
    const pos = state.selection.main.head;
    const line = state.doc.lineAt(pos);
    const text = "Ln " + line.number + ", Col " + (pos - line.from + 1);
    if (text !== chromePosition) {
      chromePosition = text;
      $("pos").textContent = text;
    }
    syncHistoryButtons(state);
  });
}

function replaceDocument(doc: string, saved: boolean) {
  const state = createEditorState(doc, view.state);
  savedDoc = saved ? state.doc : null;
  dirty = !saved;
  if (activeTab) {
    activeTab.state = state;
    activeTab.savedDoc = savedDoc;
    activeTab.dirty = dirty;
    activeTab.revision = saved ? diskRevision : null;
  }
  view.setState(state);
  syncHistoryButtons(view.state);
  renderDocumentTabs();
  scheduleEditorSessionSave();
}

registerShortcuts(SHORTCUTS);

view = new EditorView({
  state: createEditorState(WELCOME_TEXT),
  parent: $("editor"),
});
setLspDefinitionHandler(openDefinitionAt);
setLspNotifier((message) => say(message));
setLspStatusListener(() => {
  refreshDiagnosticsAvailability();
  if (view) forceLinting(view);
});
savedDoc = view.state.doc;
activeTab = {
  id: nextTabId++,
  path: null,
  suggestedName: null,
  anchor: 0,
  head: 0,
  scrollTop: 0,
  scrollLeft: 0,
  state: view.state,
  savedDoc,
  revision: null,
  dirty: false,
  languageName: "",
  problemRows: [],
};
tabRegistry.open(activeTab);
renderDocumentTabs();
view.scrollDOM.addEventListener("scroll", () => {
  if (activeTab) {
    activeTab.scrollTop = view.scrollDOM.scrollTop;
    activeTab.scrollLeft = view.scrollDOM.scrollLeft;
  }
  scheduleEditorSessionSave();
}, { passive: true });
syncHistoryButtons(view.state);

// ---------- Buttons ----------
$("btn-open").addEventListener("click", () => void guard(openFile));
$("btn-new-window").addEventListener("click", () => void guard(() => openNewWindow()));
$("btn-open-folder-new").addEventListener("click", () => void guard(openFolderInNewWindow));
$("btn-open-file-new").addEventListener("click", () => void guard(openFileInNewWindow));
$("btn-workspace-new").addEventListener("click", () => void guard(openCurrentWorkspaceInNewWindow));
$("btn-window-switcher").addEventListener("click", () => void guard(showWindowSwitcher));
($("restore-session-on-startup") as HTMLInputElement).checked =
  localStorage.getItem("talos.restore-session") === "true" ||
  localStorage.getItem("talos.restore-last-file") === "true";
$("restore-session-on-startup").addEventListener("change", (event) => {
  const enabled = (event.currentTarget as HTMLInputElement).checked;
  localStorage.setItem("talos.restore-session", String(enabled));
  if (enabled) scheduleEditorSessionSave();
  else removeWindowValue("talos.editor-session");
});
$("window-dialog-close").addEventListener("click", () =>
  ($("window-dialog") as HTMLDialogElement).close(),
);
$("close-save").addEventListener("click", () =>
  ($("close-confirm-dialog") as HTMLDialogElement).close("save"),
);
$("close-discard").addEventListener("click", () =>
  ($("close-confirm-dialog") as HTMLDialogElement).close("discard"),
);
$("close-cancel").addEventListener("click", () =>
  ($("close-confirm-dialog") as HTMLDialogElement).close("cancel"),
);
$("file-conflict-cancel").addEventListener("click", () =>
  ($("file-conflict-dialog") as HTMLDialogElement).close("cancel"),
);
$("file-conflict-reload").addEventListener("click", () =>
  ($("file-conflict-dialog") as HTMLDialogElement).close("reload"),
);
$("file-conflict-overwrite").addEventListener("click", () =>
  ($("file-conflict-dialog") as HTMLDialogElement).close("overwrite"),
);
$("btn-pdf").addEventListener("click", () => void guard(openPdfDialog));
$("btn-calc").addEventListener("click", () => void guard(() => openCalcUi(currentSelection())));
$("calc-dialog").addEventListener("close", () => {
  setActiveNav("explorer");
  view.focus();
});
$("chronicle-dialog").addEventListener("close", () => {
  setActiveNav("explorer");
  view.focus();
});
$("quick-open-dialog").addEventListener("close", () => setActiveNav("explorer"));
document.addEventListener("talos:explorer-close", () => {
  setActiveNav("explorer");
  view.focus();
});
$("btn-canvas").addEventListener("click", () => void guard(() => openCanvasUi()));
document.addEventListener("talos:canvas-close", () => {
  setActiveNav("explorer");
  view.focus();
});
$("btn-outline").addEventListener("click", () => toggleOutline());
$("outline-close").addEventListener("click", () => toggleOutline(false));
$("welcome-open-folder").addEventListener("click", () => ($("arch-open-project") as HTMLButtonElement).click());
$("welcome-open-file").addEventListener("click", () => ($("btn-open") as HTMLButtonElement).click());
$("welcome-new-file").addEventListener("click", () => void createExplorerEntry("file"));
$("welcome-overlay").addEventListener("click", (event) => {
  if (event.target === $("welcome-overlay")) {
    $("welcome-overlay").classList.add("hidden");
    view.focus();
  }
});
$("test-close").addEventListener("click", () => toggleTestPane(false));
$("test-refresh").addEventListener("click", () => void discoverTests());
$("test-run-all").addEventListener("click", () => void runAllDiscoveredTests());
document.addEventListener("talos:workspace-change", () => {
  testSections.length = 0;
  testStatuses.clear();
  if (!$("test-pane").classList.contains("hidden")) void discoverTests();
});
$("dbg-continue").addEventListener("click", () => void debugStep("continue"));
$("dbg-step-over").addEventListener("click", () => void debugStep("next"));
$("dbg-step-in").addEventListener("click", () => void debugStep("stepIn"));
$("dbg-step-out").addEventListener("click", () => void debugStep("stepOut"));
$("dbg-stop").addEventListener("click", () => void debugStep("stop"));
$("editor-split-close").addEventListener("click", () => toggleSplitEditor(false));
($("editor-secondary-tab") as HTMLSelectElement).addEventListener("change", (event) => {
  const chosenId = Number((event.currentTarget as HTMLSelectElement).value);
  const chosen = editorTabs.find((tab) => tab.id === chosenId);
  if (!chosen || !splitView || chosen === splitTab) return;
  const previous = splitTab;
  splitTab = chosen;
  splitView.setState(createSplitState(chosen));
  if (chosen === activeTab && previous && previous !== chosen) activateEditorTab(previous);
});
$("outline-refresh").addEventListener("click", renderOutline);
$("outline-search").addEventListener("input", scheduleOutlineFilter);
$("goto-line-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $("goto-line-input") as HTMLInputElement;
  const line = parseLineNumber(input.value, view.state.doc.lines);
  if (line === null) {
    $("goto-line-status").textContent = `Enter a line from 1 to ${view.state.doc.lines}.`;
    input.focus();
    return;
  }
  const position = view.state.doc.line(line).from;
  view.dispatch({ selection: { anchor: position }, scrollIntoView: true });
  ($("goto-line-dialog") as HTMLDialogElement).close();
  view.focus();
});
$("references-close").addEventListener("click", () => ($("references-dialog") as HTMLDialogElement).close());
$("workspace-symbols-close").addEventListener("click", () => ($("workspace-symbols-dialog") as HTMLDialogElement).close());
$("code-actions-close").addEventListener("click", () => ($("code-actions-dialog") as HTMLDialogElement).close());
const workspaceSymbolInput = $("workspace-symbols-query") as HTMLInputElement;
workspaceSymbolInput.addEventListener("input", () => {
  window.clearTimeout(workspaceSymbolTimer);
  const query = workspaceSymbolInput.value;
  workspaceSymbolTimer = window.setTimeout(() => void queryWorkspaceSymbols(query), 250);
});
workspaceSymbolInput.addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (!workspaceSymbolRows.length) return;
    const delta = event.key === "ArrowDown" ? 1 : -1;
    workspaceSymbolActive = Math.max(0, Math.min(workspaceSymbolRows.length - 1, workspaceSymbolActive + delta));
    renderWorkspaceSymbols();
  } else if (event.key === "Enter") {
    event.preventDefault();
    void activateWorkspaceSymbol(workspaceSymbolActive);
  }
});
$("set-language-close").addEventListener("click", () => ($("set-language-dialog") as HTMLDialogElement).close());
$("set-language-apply").addEventListener("click", () => {
  const name = ($("set-language-input") as HTMLInputElement).value;
  void (async () => {
    const ok = await setLanguageByName(name, activeTab, true);
    const status = $("set-language-status");
    if (ok) {
      status.textContent = `Language set to ${currentLanguageName}.`;
      ($("set-language-dialog") as HTMLDialogElement).close();
      view.focus();
    } else {
      status.textContent = `No language matched "${name}". Try TypeScript, Python, HTML, JSON, Rust...`;
    }
  })();
});
$("set-language-input").addEventListener("keydown", (event) => {
  if (event.key === "Enter") { event.preventDefault(); $("set-language-apply").click(); }
});
$("lang").addEventListener("click", openSetLanguageDialog);
$("lang").title = "Set language mode";
$("lang").style.cursor = "pointer";
for (const dialogId of ["goto-line-dialog", "symbol-dialog", "references-dialog", "workspace-symbols-dialog", "code-actions-dialog", "set-language-dialog"]) {
  $(dialogId).addEventListener("close", () => view.focus());
}
$("symbol-search").addEventListener("input", () => {
  symbolPickerIndex = 0;
  scheduleSymbolFilter();
});
$("symbol-search").addEventListener("keydown", (event) => {
  if (!["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) return;
  flushSymbolFilter();
  const rows = [...$("symbol-results").querySelectorAll<HTMLButtonElement>(".workspace-result")];
  if (event.key === "Enter") {
    event.preventDefault();
    rows[symbolPickerIndex]?.click();
    return;
  }
  if (!rows.length) return;
  event.preventDefault();
  symbolPickerIndex =
    (symbolPickerIndex + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
  rows.forEach((row, index) => {
    row.classList.toggle("active", index === symbolPickerIndex);
    row.setAttribute("aria-selected", String(index === symbolPickerIndex));
  });
  rows[symbolPickerIndex].scrollIntoView({ block: "nearest" });
});
$("symbol-dialog-close").addEventListener("click", () =>
  ($("symbol-dialog") as HTMLDialogElement).close(),
);
$("btn-undo").addEventListener("click", () => {
  undo(view);
  view.focus();
});
$("btn-redo").addEventListener("click", () => {
  redo(view);
  view.focus();
});
$("btn-save").addEventListener("click", () => void guard(() => saveFile()));
$("btn-saveas").addEventListener("click", () => void guard(() => saveFile(true)));
$("btn-run").addEventListener("click", () => void guard(runFile));
$("btn-build").addEventListener("click", () => void guard(buildFile));
$("btn-build-run").addEventListener("click", () => void guard(buildFile));
$("btn-build-clear").addEventListener("click", clearBuild);
$("btn-debug-clear").addEventListener("click", () => {
  $("debug-output").textContent = "";
  setDebugStatus("No session yet");
});
function openSettingsDialog() {
  const dialog = $("settings-dialog") as HTMLDialogElement;
  ($("set-autosave") as HTMLInputElement).checked =
    localStorage.getItem("talos.autosave") === "true";
  ($("set-format-on-save") as HTMLInputElement).checked =
    localStorage.getItem("talos.format-on-save") === "true";
  ($("set-minimap") as HTMLInputElement).checked =
    localStorage.getItem("talos.minimap") === "on";
  ($("set-restore-session") as HTMLInputElement).checked =
    ($("restore-session-on-startup") as HTMLInputElement).checked;
  if (!dialog.open) dialog.showModal();
}

$("settings-close").addEventListener("click", () =>
  ($("settings-dialog") as HTMLDialogElement).close(),
);
$("set-autosave").addEventListener("change", (event) => {
  localStorage.setItem("talos.autosave", String((event.currentTarget as HTMLInputElement).checked));
});
$("set-format-on-save").addEventListener("change", (event) => {
  localStorage.setItem("talos.format-on-save", String((event.currentTarget as HTMLInputElement).checked));
});
$("set-minimap").addEventListener("change", (event) => {
  const enabled = (event.currentTarget as HTMLInputElement).checked;
  localStorage.setItem("talos.minimap", enabled ? "on" : "off");
  document.documentElement.dataset.minimap = enabled ? "on" : "off";
  scheduleEditorMeasure();
  if (enabled) scheduleMinimapDraw();
});
$("set-restore-session").addEventListener("change", (event) => {
  const enabled = (event.currentTarget as HTMLInputElement).checked;
  const header = $("restore-session-on-startup") as HTMLInputElement;
  header.checked = enabled;
  header.dispatchEvent(new Event("change"));
});

let projectCommands: { build?: [string, string[]]; test?: [string, string[]] } = {};

async function refreshProjectButtons() {
  const root = getWindowValue("talos.workspace-root");
  projectCommands = {};
  if (root && !android) {
    try {
      const listing = await invoke<{ entries: Array<{ name: string }> }>("list_project_directory", {
        root,
        path: root,
        exclusions: [],
        showHidden: false,
        showIgnored: true,
      });
      const names = new Set(listing.entries.map((entry) => entry.name));
      if (names.has("Cargo.toml")) {
        projectCommands.build = ["cargo", ["build"]];
        projectCommands.test = ["cargo", ["test"]];
      } else if (names.has("package.json")) {
        try {
          const parsed = JSON.parse(await invoke<string>("read_file", { path: `${root}/package.json` })) as {
            scripts?: Record<string, string>;
          };
          if (parsed.scripts?.build) projectCommands.build = ["npm", ["run", "build"]];
          if (parsed.scripts?.test) projectCommands.test = ["npm", ["test"]];
        } catch { /* build/test buttons simply stay hidden */ }
      } else if (names.has("go.mod")) {
        projectCommands.build = ["go", ["build", "./..."]];
        projectCommands.test = ["go", ["test", "./..."]];
      } else if (names.has("Makefile")) {
        projectCommands.build = ["make", []];
        projectCommands.test = ["make", ["test"]];
      } else if (names.has("pom.xml")) {
        projectCommands.build = ["mvn", ["package"]];
        projectCommands.test = ["mvn", ["test"]];
      } else if (names.has("build.gradle") || names.has("build.gradle.kts")) {
        const gradle = names.has("gradlew") ? "./gradlew" : "gradle";
        projectCommands.build = [gradle, ["build"]];
        projectCommands.test = [gradle, ["test"]];
      } else if (names.has("pyproject.toml") || names.has("requirements.txt") || names.has("setup.py")) {
        projectCommands.test = ["python3", ["-m", "pytest", "-q"]];
      }
    } catch { /* no workspace listing yet */ }
  }
  $("btn-project-build").classList.toggle("hidden", !projectCommands.build);
  $("btn-project-test").classList.toggle("hidden", !projectCommands.test);
}

async function runProjectCommand(kind: "build" | "test") {
  const root = getWindowValue("talos.workspace-root");
  const command = projectCommands[kind];
  if (!root || !command) return;
  showPanel(true);
  showTab("build");
  $("build-output").textContent = "";
  setRunProblemRows([]);
  const [program, args] = command;
  appendBuild(`Running ${program} ${args.join(" ")} in ${root}...\n`, "dim");
  appendDebug(`▶ project ${kind} — ${program} ${args.join(" ")}\n`, "dim");
  setBuildStatus(`Running ${kind}…`, "");
  try {
    const result = await invoke<{ program: string; stdout: string; stderr: string; code: number }>(
      "run_project_command",
      { root, program, args, env: launchEnv(), cwd: launchCwd(root) },
    );
    finishBuild({ stdout: result.stdout, stderr: result.stderr, code: result.code, language: result.program });
  } catch (error) {
    appendBuild(`Project ${kind} failed: ${String(error)}\n`, "err");
    appendDebug(`— project ${kind} failed: ${String(error)}\n`, "err");
    setBuildStatus("Build failed", "error");
    setRunProblemRows([genericProblemRow(String(error), "Build")]);
  }
}

$("btn-project-build").addEventListener("click", () => void guard(() => runProjectCommand("build")));
$("btn-project-test").addEventListener("click", () => void guard(() => runProjectCommand("test")));
document.addEventListener("talos:workspace-change", () => void refreshProjectButtons());
// Deferred: probing the workspace root for build/test buttons is not on
// the first-paint path.
whenIdle(() => void refreshProjectButtons(), 1200);

renderChangeImpact();
$("btn-impact-clear").addEventListener("click", () => {
  recentVerifications.length = 0;
  renderChangeImpact();
});
$("btn-run-send").addEventListener("click", sendRunInput);
$("run-input").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    sendRunInput();
  }
});
$("btn-preview").addEventListener("click", previewHtml);
$("btn-preview-close").addEventListener("click", closeHtmlPreview);
$("btn-panel").addEventListener("click", togglePanel);
$("btn-panel-close").addEventListener("click", () => showPanel(false));
$("btn-panel-max").addEventListener("click", () =>
  setPanelMaximized(!$("editor-region").classList.contains("panel-maximized"))
);
$("problems-severity").addEventListener("change", () => renderProblems());
$("btn-error-rules").addEventListener("click", openErrorRulesDialog);
document.addEventListener("talos:open-sentinel", () => {
  void guard(openSentinelUi);
});
document.addEventListener("talos:error-rules-changed", () => {
  if (activeTab) forceLinting(view);
});
$("theme-select").addEventListener("change", () => {
  const id = ($("theme-select") as HTMLSelectElement).value as BuiltinThemeId;
  void clearExtensionThemePreference()
    .then(() => applyBuiltinTheme(id))
    .catch((e: unknown) => say("Could not save theme preference: " + String(e)));
});
$("editor-font").addEventListener("change", () => {
  const font = ($("editor-font") as HTMLSelectElement).value;
  applyEditorFont(font);
  localStorage.setItem("talos.editor-font", font);
});
$("ui-scale").addEventListener("change", () => {
  applyUiScale(Number(($("ui-scale") as HTMLSelectElement).value));
});
installGlobalShortcuts();
initShortcutsUi();
initSourceControl();
$("btn-shortcuts").addEventListener("click", openShortcutsDialog);
const nativeWindow = getCurrentWindow();
// GNOME/GTK can still show a native headerbar after window creation even when
// the config requests no decorations. Remove it from the renderer once the
// window is live; unsupported platforms simply ignore the no-op.
void nativeWindow.setDecorations(false).catch(() => {
  // No in-app decoration to remove on mobile or restricted platforms.
});
$("win-min").addEventListener("click", () => {
  void nativeWindow.minimize().catch((error: unknown) => say(`Could not minimize window: ${String(error)}`));
});
function syncWindowMaxButton() {
  void nativeWindow.isMaximized().then((maximized) => {
    const button = $("win-max");
    button.textContent = maximized ? "❐" : "□";
    button.title = maximized ? "Restore window" : "Maximize window";
    button.setAttribute("aria-label", button.title);
  }).catch(() => {
    // Some platforms do not expose maximize state; the button still works.
  });
}
$("win-max").addEventListener("click", () => {
  void nativeWindow.toggleMaximize()
    .then(() => syncWindowMaxButton())
    .catch((error: unknown) => say(`Could not maximize window: ${String(error)}`));
});
syncWindowMaxButton();
$("win-close").addEventListener("click", () => {
  void guard(() => nativeWindow.close());
});
void nativeWindow
  .onCloseRequested(async (event) => {
    await handleWindowCloseRequest(event);
  })
  .catch((error: unknown) => say(`Could not guard window close: ${String(error)}`));
document.addEventListener("talos:side-pane-change", (event) => {
  const id = (event as CustomEvent<string | null>).detail;
  if (id) $("main").dataset.activeSidePane = id;
  else if ($("main").dataset.activeSidePane === "source-control-pane") {
    delete $("main").dataset.activeSidePane;
  }
  syncSidePane();
  scheduleEditorMeasure();
});
document.addEventListener("talos:source-control-closed", () => {
  if (explorerWasOpenBeforeSourceControl) setExplorerVisible(true);
  setActiveNav(previousNavBeforeSourceControl ?? "explorer");
  previousNavBeforeSourceControl = null;
  syncSidePane();
  scheduleEditorMeasure();
});
document.addEventListener("talos:pdf-focus-change", () => {
  scheduleLayoutSync("pdf-focus");
  scheduleEditorMeasure();
});
installWorkspaceResizers();
installToolbarOverflow();
initPreviewControls();
applyBuiltinTheme(activeBuiltinTheme, false);
applyEditorFont(localStorage.getItem("talos.editor-font") ?? "default");
applyEditorFontSize(editorFontSize);
applyUiScale(Number(localStorage.getItem("talos.ui-scale")) || 1);
for (const b of document.querySelectorAll<HTMLElement>("[data-tab]")) {
  b.addEventListener("click", () => {
    const tab = b.dataset.tab as BottomTab | undefined;
    if (tab && tab in bottomViews) showTab(tab, true);
  });
}
initPdfPane();
initArchitectureExplorer(openAny, (oldPath, newPath) => {
  if (!currentPath) return;
  const normalize = (path: string) => path.replace(/\\/g, "/").replace(/\/$/, "");
  const normalizedOld = normalize(oldPath);
  const normalizedCurrent = normalize(currentPath);
  if (normalizedCurrent !== normalizedOld && !normalizedCurrent.startsWith(`${normalizedOld}/`)) return;
  if (newPath) {
    currentPath = newPath + normalizedCurrent.slice(normalizedOld.length);
    breadcrumbPath = currentPath;
    if (activeTab) activeTab.path = currentPath;
  } else {
    currentPath = null;
    breadcrumbPath = null;
    savedDoc = null;
    dirty = true;
    if (activeTab) {
      activeTab.path = null;
      activeTab.savedDoc = null;
      activeTab.dirty = true;
    }
  }
  refreshTitle();
  renderDocumentTabs();
}, (path) => {
  const normalize = (value: string) => value.replace(/\\/g, "/");
  if (!currentPath || normalize(currentPath) !== normalize(path)) return null;
  return {
    modified: dirty,
    errors: problemRows.filter((row) => row.severity === "error").length,
    warnings: problemRows.filter((row) => row.severity === "warning").length,
  };
});
installExplorerResizer();
installSplitResizer();
function updateWorkspaceLabel() {
  const workspace = getWindowValue("talos.workspace-root");
  const label = workspace?.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
  $("workspace-name").textContent = label ?? "No workspace";
  $("btn-workspace").title = workspace ? `Workspace: ${workspace}` : "Choose workspace";
}

function setActiveNav(view: string) {
  for (const button of document.querySelectorAll<HTMLElement>("#activity-bar [data-view]")) {
    const active = button.dataset.view === view;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}

function setExplorerVisible(open: boolean): void {
  document.dispatchEvent(
    new CustomEvent<{ open: boolean }>("talos:explorer-visibility", { detail: { open } })
  );
}

updateWorkspaceLabel();
document.addEventListener("talos:workspace-change", updateWorkspaceLabel);
document.addEventListener("talos:open-path", (event) => {
  const path = (event as CustomEvent<string>).detail;
  if (typeof path === "string") void guard(() => openAny(path));
});
document.addEventListener("talos:open-error", (event) => {
  const detail = (event as CustomEvent<string>).detail;
  if (typeof detail === "string") say(detail);
});
$("btn-workspace").addEventListener("click", () => void guard(() => chooseWorkspace()));
$("breadcrumb-root").addEventListener("click", () => $("btn-architecture").click());
$("btn-command-palette").addEventListener("click", () => openCommandPalette());

const activityBar = $("activity-bar");
const activityToggle = $("btn-activity-toggle");
activityBar.classList.toggle("expanded", getWindowValue("talos.activity-bar-expanded") === "true");
activityToggle.title = activityBar.classList.contains("expanded") ? "Collapse navigation" : "Expand navigation";
activityToggle.addEventListener("click", () => {
  const expanded = activityBar.classList.toggle("expanded");
  setWindowValue("talos.activity-bar-expanded", String(expanded));
  activityToggle.title = expanded ? "Collapse navigation" : "Expand navigation";
});

for (const button of document.querySelectorAll<HTMLElement>("#activity-bar [data-view]")) {
  button.addEventListener("click", () => {
    const view = button.dataset.view;
    if (button.getAttribute("aria-disabled") === "true") {
      say("Source Control is not available in this build.");
      return;
    }
    switch (view) {
      case "explorer":
        if (!$("source-control-pane").classList.contains("hidden")) {
          ($("sc-close") as HTMLButtonElement).click();
        }
        $("btn-architecture").click();
        setActiveNav(view);
        break;
      case "source-control": {
        const sourcePane = $("source-control-pane");
        if (!sourcePane.classList.contains("hidden")) {
          ($("sc-close") as HTMLButtonElement).click();
          break;
        }
        previousNavBeforeSourceControl =
          document.querySelector<HTMLElement>("#activity-bar [data-view].active")?.dataset.view ?? "explorer";
        explorerWasOpenBeforeSourceControl = !$("architecture").classList.contains("hidden");
        if (explorerWasOpenBeforeSourceControl) setExplorerVisible(false);
        void guard(openSourceControl);
        setActiveNav(view);
        break;
      }
      case "search":
        openQuickOpen();
        setActiveNav(view);
        break;
      case "run":
        showPanel(true);
        showTab("output");
        $("btn-run").focus();
        setActiveNav(view);
        break;
      case "tests":
        toggleTestPane();
        break;
      case "extensions":
        $("btn-ext").click();
        setActiveNav(view);
        break;
      case "chronicle":
        void guard(() => openChronicleUi());
        setActiveNav(view);
        break;
      case "observatory":
        openObservatory();
        setActiveNav(view);
        break;
      case "opencode":
        void guard(() => toggleOpenCodePane());
        break;
      case "canvas":
        void openCanvasUi();
        setActiveNav(view);
        break;
      case "calc":
        void openCalcUi();
        setActiveNav(view);
        break;
      case "database":
        openSqlWorkbench();
        setActiveNav(view);
        break;
    }
  });
}

function restoreSelect(id: string, key: string): void {
  const select = $(id) as HTMLSelectElement;
  const saved = getWindowValue(key);
  const values = new Set(Array.from(select.options, (option) => option.value));
  if (saved && values.has(saved)) select.value = saved;
  select.addEventListener("change", () => setWindowValue(key, select.value));
}

restoreSelect("problems-severity", "talos.problems-severity");
restoreSelect("run-language", "talos.run-language");
const runArgsInput = $("run-args") as HTMLInputElement;
const savedRunArgs = getWindowValue("talos.run-args");
if (savedRunArgs && savedRunArgs.length <= 4096) runArgsInput.value = savedRunArgs;
try {
  launchConfigs = sanitizeLaunchConfigs(JSON.parse(getWindowValue("talos.launch-configs") || "[]"));
} catch {
  launchConfigs = [];
}
{
  const savedActive = getWindowValue("talos.launch-config-active");
  const restored = savedActive
    ? launchConfigs.find((config) => config.id === savedActive) ?? null
    : null;
  if (restored) {
    activeLaunchConfigId = restored.id;
    runArgsInput.value = restored.args;
  }
}
refreshLaunchConfigSelect();
const launchConfigSelect = $("launch-config") as HTMLSelectElement;
launchConfigSelect.addEventListener("change", () => {
  const value = launchConfigSelect.value;
  if (value === "__new__") {
    openLaunchConfigDialog(null);
    // Keep the previous selection visible until the dialog saves/cancels.
    refreshLaunchConfigSelect();
    return;
  }
  const config = launchConfigs.find((entry) => entry.id === value) ?? null;
  applyLaunchConfig(config);
});
$("lc-save").addEventListener("click", saveLaunchConfigFromDialog);
$("lc-cancel").addEventListener("click", () => ($("launch-config-dialog") as HTMLDialogElement).close());
$("lc-delete").addEventListener("click", () => {
  const editing = launchConfigs.find((entry) => entry.id === launchConfigEditingId) ?? null;
  ($("launch-config-dialog") as HTMLDialogElement).close();
  if (editing?.id === activeLaunchConfigId) deleteActiveLaunchConfig();
  else if (editing) {
    launchConfigs = launchConfigs.filter((entry) => entry.id !== editing.id);
    persistLaunchConfigs();
    refreshLaunchConfigSelect();
    say(`Launch configuration "${editing.name}" deleted.`);
  }
});
runArgsInput.addEventListener("change", () => {
  setWindowValue("talos.run-args", runArgsInput.value);
  const active = activeLaunchConfig();
  if (active && runArgsInput.value !== active.args) {
    // Manual Args edit wins: env/cwd of the configuration no longer apply.
    activeLaunchConfigId = null;
    persistLaunchConfigs();
    refreshLaunchConfigSelect();
    say("Launch configuration detached (Args edited manually).");
  }
});
runArgsInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    void guard(runFile);
  }
});
if (getWindowValue("talos.panel-visible") === "false") showPanel(false, false);
if (
  getWindowValue("talos.panel-maximized") === "true" &&
  getWindowValue("talos.panel-visible") !== "false"
) {
  setPanelMaximized(true);
}
const savedPanelTab = getWindowValue("talos.bottom-panel-tab");
if (savedPanelTab && savedPanelTab in bottomViews) showTab(savedPanelTab as BottomTab);
if (getWindowValue("talos.outline-visible") === "true") toggleOutline(true);
syncLayout("init");
document.addEventListener("talos:workspace-change", refreshTitle);
document.addEventListener("talos:workspace-files-changed", (event) => {
  const detail = (event as CustomEvent<{ root?: string; paths?: string[] }>).detail;
  if (detail?.root && Array.isArray(detail.paths)) {
    void errorChronicle.linkPendingErrorsToChangedPaths(detail.root, detail.paths);
  }
});
void listen<FileSavedNotice>("talos://file-saved", (event) => {
  if (event.payload.owner === getCurrentWindow().label) captureVerifiedBaseline();
  void errorChronicle.linkPendingErrorsToChangedPaths(
    getWindowValue("talos.workspace-root") ?? "",
    [event.payload.path]
  );
  if (event.payload.owner !== getCurrentWindow().label) {
    const changedTab = editorTabs.find((tab) =>
      tab.path && documentKey(tab.path) === documentKey(event.payload.path) &&
      tab.revision !== event.payload.revision,
    );
    if (changedTab) {
      say(`${changedTab.path} was saved by another Talos window. Saving here will require confirmation.`);
    }
  }
}).catch((error: unknown) => say(`Could not subscribe to file changes: ${String(error)}`));
void listen<{ root: string; changes: { path: string; kind: string }[] } | string>(
  "architecture://changed",
  (event) => {
    const normalize = (path: string) => path.replace(/\\/g, "/").replace(/\/$/, "");
    const payload = event.payload;
    const changedPaths = (
      typeof payload === "string" ? [payload] : payload.changes.map((change) => change.path)
    ).map(normalize);
    const changedTabs = editorTabs.filter((tab) => {
      if (!tab.path) return false;
      const path = normalize(tab.path);
      return changedPaths.some((changed) => path === changed || path.startsWith(`${changed}/`));
    });
    if (!changedTabs.length) return;
    if (externalCheckTimer) window.clearTimeout(externalCheckTimer);
    externalCheckTimer = window.setTimeout(() => {
      externalCheckTimer = 0;
      void Promise.all(changedTabs.map((tab) => checkExternalFileRevision(tab))).catch((error: unknown) => {
        say(`Could not check open files for external changes: ${String(error)}`);
      });
    }, 250);
  },
).catch((error: unknown) => say(`Could not subscribe to workspace file changes: ${String(error)}`));
void initExtensions({
  setTheme: (def: ThemeDef | null) => {
    if (def) {
      reconfigureTabThemes(buildTheme(def));
      applyUi(def.ui ?? {});
      ($("theme-select") as HTMLSelectElement).value = "extension";
      localStorage.setItem(themeMigrationKey, "2");
    } else {
      applyBuiltinTheme(activeBuiltinTheme, false);
    }
  },
  setIconPack: (pack) => setExplorerIconPack(pack),
  newFromTemplate: async (filename: string, content: string) => {
    currentPath = null;
    breadcrumbPath = null;
    diskRevision = null;
    suggestedName = filename;
    showNewUntitledTab(filename, content);
    await setLanguage(filename);
    refreshTitle();
    view.focus();
  },
  insertText: (text: string) => {
    view.dispatch(view.state.replaceSelection(text));
    view.focus();
  },
});
initAiPasteUi({ insert: insertPastedCode });
initSqlWorkbench();
initMinimap();
renderMeter(measure([], 1));
syncWelcomeOverlay();
// The window starts hidden and is shown on the first painted frames, so
// opening feels like a fade-in instead of a white pop. A backend watchdog
// force-shows it after a few seconds if this ever fails to run.
requestAnimationFrame(() => requestAnimationFrame(() => {
  void getCurrentWindow().show().catch(() => undefined);
}));
refreshTitle();
view.focus();

const runButton = $("btn-run") as HTMLButtonElement;
void isAndroid()
  .then((isMobile) => {
    android = isMobile;
    if (android) {
      productName = "Talos Pocket";
      $("brand").querySelector(".brand-name")!.textContent = "TALOS POCKET";
      $("window-controls").classList.add("hidden");
      refreshTitle();
      runButton.textContent = "▶ Run";
      runButton.title = "Run Python, JavaScript, C, C++, or Java locally through Termux.";
      $("btn-build").classList.add("hidden");
      $("btn-build-run").classList.add("hidden");
    }
  })
  .catch((e: unknown) => {
    say("Could not detect platform: " + String(e));
  });

async function initializeWindowContext() {
  try {
    const context = await invoke<WindowContext>("take_window_context");
    if (context.workspacePath) openWorkspace(context.workspacePath);

    let path = context.initialPath;
    if (!path && getCurrentWindow().label === "main") {
      path = await invoke<string | null>("startup_file");
    }
    const restoreEnabled =
      getCurrentWindow().label === "main" &&
      ($("restore-session-on-startup") as HTMLInputElement).checked;
    const restored = restoreEnabled ? await restoreEditorSession() : false;
    if (!path && restoreEnabled && !restored) {
      path = getWindowValue("talos.open-file");
    }
    if (path) {
      try {
        // `talos-gui ~/some/folder` opens that folder as the workspace
        // instead of failing to read it as a file.
        if (await pathIsDirectory(path)) openWorkspace(path);
        else await openAny(path);
      } catch (error) {
        say(`Could not restore ${path}: ${String(error)}`);
      }
    }
  } catch (error) {
    say(`Could not initialize this window: ${String(error)}`);
  }
}

void initializeWindowContext();
