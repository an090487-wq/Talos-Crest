"""Part I: Talos Crest engineering chapters."""

from __future__ import annotations

PART = {
    "num": "I",
    "title": "Talos Crest Engineering",
    "subtitle": "How the product is built, what it guarantees, and where its limits are.",
    "summary": (
        "This part documents the desktop editor as it exists in the repository: the "
        "process model, editor, language intelligence, workspace, source control, "
        "runtimes, creative tools, Chronicle, extensions, layout, release pipeline, "
        "and security posture. Product claims are tied to installed components and "
        "to code paths, not to aspirations."
    ),
}

CHAPTERS = [
    {
        "id": "product-vision",
        "title": "Product Vision and Honest Capability Claims",
        "deck": (
            "Talos Crest is a local-first, offline desktop IDE. Its advantage is not a "
            "longer feature list than a cloud editor; it is that every claim can be "
            "verified on the machine in front of you."
        ),
        "markup": """
## Why Talos Exists

Talos Crest is built for developers who want a professional editing environment that
does not require an account, a network connection, or a vendor service. The editor,
workspace, source control, terminal, creative tools, and error memory all run on the
local machine. Network access exists only where a feature is explicitly network-facing,
such as GitHub integration, and it is never a prerequisite for opening, editing,
building, running, or saving code.

The product thesis is simple: **local-first, branded, honest**. Local-first means the
working state lives on disk and survives restarts. Branded means the interface is a
coherent Talos product rather than a reskinned generic shell. Honest means Talos does
not display a capability it cannot deliver with the toolchains actually installed.

## The Non-Negotiables

| Constraint | What it means in practice |
|---|---|
| Offline by default | No startup network call is required; the editor and workspace function with networking disabled. |
| Tauri 2 + Rust core | The desktop shell is Tauri 2 with a Rust backend and a TypeScript/CodeMirror frontend. |
| Branded shell | Custom header, header-only window controls, native decorations disabled, no separate native headerbar. |
| Git CLI only | Source Control shells out to Git with explicit commands and never reimplements object storage. |
| Persisted state | Per-window layout, open files, panel state, and editor session restore safely. |
| Honest intelligence | Diagnostics, completion, hover, definition, and formatting are claimed only when a component provides them. |
| Bounded local data | Chronicle and caches have explicit limits and redaction; no unbounded background store. |
| Reproducible releases | Desktop artifacts are built by scripts and recorded with SHA-256 hashes. |

## What Talos Is Not

Talos is not a cloud IDE, not a language-server bundle, and not a debugger front end.
It does not ship every compiler, interpreter, or language server. It does not claim
semantic understanding where only pattern checks exist. It does not silently run
network commands or rewrite files behind the user's back. Those boundaries are
features: they make the tool predictable.

> **Honesty rule.** If a capability depends on an external executable, the interface
> must say whether that executable is present. A missing toolchain is reported as a
> missing toolchain, never as a Talos bug or a successful run.

## Capability Truth Table

| Capability | Provided by | When unavailable |
|---|---|---|
| Syntax highlighting | CodeMirror language data | Falls back to plain text |
| Local diagnostics | Talos parser nodes and pattern rules | Always available |
| Semantic diagnostics | Configured language server | Local checks continue; status says server is missing |
| Completion | Snippet packs and language server | Snippet completion may still work on demand |
| Hover, definition | Language server | Action reports that no provider is active |
| Formatting | Language server | Action reports that no formatter is active |
| Run / build | Installed compiler or interpreter | Talos reports the missing tool or command failure |
| Debugging | Not provided | Talos does not claim a debugger |
| Source control | Git CLI | Talos reports the Git error verbatim |

## Decision Rules for New Features

1. Does it work with networking disabled? If not, it needs an explicit, visible network boundary.
2. Does it preserve or improve the editor's typing latency? If not, move work off the keystroke path.
3. Can its capability be verified from installed components? If not, do not advertise it.
4. Does it have a bounded failure mode? If not, add limits, timeouts, and cleanup before shipping.
5. Does it respect per-window state and user layout choices? If not, it will feel foreign.

## The Cost of Dishonest UI

A UI that shows a completion popup with no results, a diagnostics panel that never
updates, or a Run button that fails silently trains the user to distrust the whole
application. Talos therefore prefers explicit empty states: "no language server is
installed", "this file is read-only inside the AppImage", "the language has no run
command configured". A precise negative is more useful than a vague positive.

## Chapter Summary

Talos competes on trust and locality. The remaining chapters explain how that trust is
implemented: a small process model, a carefully bounded editor, honest language
intelligence, explicit Git commands, reproducible builds, and local-only memory.
""",
    },
    {
        "id": "architecture",
        "title": "Architecture and Process Model",
        "deck": (
            "A Tauri shell, a Rust core, and a single CodeMirror document host. "
            "Understanding the boundaries explains most of the product's behavior."
        ),
        "markup": """
## Process Topology

Talos Crest has three cooperating layers. The webview renders the interface and owns
the editor state. The Rust backend owns the filesystem, processes, Git, SQLite, and
window lifecycle. Tauri's IPC bridge carries typed commands and events between them.

| Layer | Responsibilities | Must not own |
|---|---|---|
| Webview (TypeScript) | DOM, CodeMirror, layout, tabs, panels, dialogs, editor state | Direct filesystem or process access |
| Rust backend | Files, scans, Git, terminal PTY, runs, extensions, Chronicle, windows | Editor document rendering |
| Tauri bridge | Command invocation, event delivery, window routing | Business logic |

This split is deliberate. The webview is the least trusted environment; it cannot read
arbitrary paths or spawn processes on its own. Every privileged action goes through a
named command that validates its inputs.

## Repository Map

| Path | Role |
|---|---|
| `app/src/main.ts` | Shell wiring, editor lifecycle, tabs, panels, commands, layout |
| `app/src/lsp.ts` | Language Server Protocol client and editor feature adapters |
| `app/src/diagnostics.ts` | Local diagnostics pipeline and merged linter |
| `app/src/workspace.ts` | Workspace state and subscriptions |
| `app/src/architecture.ts` | Explorer, quick open, graph, Observatory UI |
| `app/src/source-control.ts` | Source Control view and Git actions |
| `app/src/extensions.ts` | Extension market, install, enable, remove |
| `app/src/canvas/`, `app/src/calc/` | Creative and calculator modules |
| `app/src-tauri/src/lib.rs` | Commands, scans, Git, runs, extensions, windows |
| `app/src-tauri/src/lsp.rs` | Language server process and JSON-RPC framing |
| `app/src-tauri/src/terminal.rs` | Pseudo-terminal sessions |
| `app/src-tauri/src/chronicle.rs` | Chronicle store, search, timeline, decisions |
| `core/src/language.rs` | Language registry model and command rendering |
| `languages/*.json` | Built-in language run, build, and LSP configuration |
| `registry/index.json` | Extension catalog and checksums |

## The Editor Host

Talos creates one `EditorView` and swaps `EditorState` objects as tabs change. This
keeps a single DOM host, avoids re-creating extensions, and preserves undo history per
tab. Tab switches restore `scrollTop`; panel toggles and font changes trigger coalesced
remeasurement rather than per-keystroke work.

The editor owns:

- document text and selection,
- per-tab undo history,
- language support and diagnostics state,
- search panel state,
- scroll position,
- dirty and saved-document references.

The shell owns tabs, activation, saving, and persistence. Keeping those separate is
what makes tab switching cheap.

## Command and Event Boundaries

Commands are request/response. Events are one-way streams used for work that outlives a
single call.

| Channel | Direction | Examples |
|---|---|---|
| `invoke` command | Webview to Rust | `read_file`, `write_file_checked`, `scan_project`, `run_file_interactive` |
| `talos://run-event` | Rust to webview | Run start, stdout, stderr, exit |
| `talos://terminal-output` | Rust to webview | PTY bytes and exit |
| `talos://lsp-message` | Rust to webview | Framed language-server JSON-RPC |
| `talos://lsp-exit` | Rust to webview | Server exit reason |
| `architecture://watch-error` | Rust to webview | Workspace watcher failure |

Events carry identifiers so a window can ignore traffic that belongs to another
window or an ended session.

## Startup and Shutdown

@@flow:talos-startup

Startup restores settings and session before scanning, so a slow workspace never
blocks the first paint of the shell. Shutdown is guarded: dirty tabs are saved or
explicitly discarded, a backend watchdog prevents a hung renderer from trapping the
window, and the renderer cancels the watchdog once it takes over.

@@flow:talos-window-close

## Failure Boundaries

Each boundary has a defined failure mode:

- A failed file read leaves existing tabs untouched and reports the path.
- A failed run returns captured stdout, stderr, and an exit code.
- A failed Git command returns Git's own message rather than inventing one.
- A language server that exits clears editor intelligence and says why.
- A failed extension install rolls back the manifest, state, and language file.
- A failed save during close cancels the close rather than discarding data.

## Why a Single Document Host

Multiple CodeMirror instances would multiply extension state, leak listeners, and make
global commands ambiguous. One host with many states gives Talos a single place to
attach diagnostics, search, measurement, and shortcuts. The cost is that tab switching
must explicitly restore scroll and state, which the shell does.

## Chapter Summary

The process model is intentionally small: webview for rendering, Rust for privileges,
IPC for the boundary. Most defects in a system like this come from breaking that
boundary, so the next chapters examine each subsystem with the boundary in mind.
""",
    },
    {
        "id": "editor-document",
        "title": "The Editor and Document Model",
        "deck": (
            "One CodeMirror host, one state per tab, explicit dirty tracking, and "
            "save paths that never silently discard work."
        ),
        "markup": """
## Document State

An editor tab stores more than text. It stores the state needed to restore the user's
place and to decide whether a save is safe.

| Field | Purpose |
|---|---|
| `path` | Absolute path when the document is backed by a file |
| `suggestedName` | Proposed name for an unsaved document |
| `state` | CodeMirror `EditorState`, including undo history |
| `savedDoc` | Text snapshot at the last successful save |
| `revision` | On-disk revision token used for conflict detection |
| `dirty` | Whether the current text differs from `savedDoc` |
| `languageName` | Resolved CodeMirror language name |
| `scrollTop` | Restored scroll position on tab activation |
| `problemRows` | Diagnostics rendered for the Problems list |

## Dirty Tracking

Dirty state is computed by comparing document length first, then content. Length is a
cheap rejection test; full comparison only runs when lengths match. The dirty marker is
only rebuilt when the boolean actually changes, so fast typing does not rebuild the tab
strip on every key.

## Saving and Conflicts

Saving uses a revision-aware write. The backend receives the document text and the
revision the editor last read. If the file changed on disk, the write is refused and
the user chooses to overwrite, reload, or cancel.

| Situation | Behavior |
|---|---|
| Normal save | Atomic write, new revision returned, dirty cleared |
| File changed on disk | Conflict dialog: overwrite, reload, cancel |
| File deleted on disk | Save reports deletion; reload reports missing file |
| Read-only AppImage path | Save As is offered instead of overwriting |
| Same path open twice | Save is refused with a clear tab-activation message |
| Binary file | Read-only preview; text save is not offered |

> **Never discard silently.** If a save fails during window close, the close is
> cancelled and the failing file is named. The editor does not trade user work for a
> clean shutdown.

## Opening Files

@@flow:talos-open-file

The open path is deliberately uniform: Explorer, Quick Open, file dialogs, recents, and
drag-and-drop all funnel into the same loader. That loader reuses an existing tab when
possible, detects binary files, reads a snapshot with a revision, creates a tab, loads
language support, and probes for a language server.

## Language Support Loading

Syntax support comes from CodeMirror language data, matched by file name. Language
loading is asynchronous and applied through a compartment, so a slow language package
never blocks the tab from appearing. If no parser matches, the tab opens as plain text
instead of failing.

Language support is separate from run configuration and separate from language-server
intelligence. A file can have highlighting with no run command, or a run command with
no server. Talos reports those independently.

## Persistence and Restore

Open tabs, active file, cursor anchors, scroll positions, panel visibility, and per
window sizes are persisted through per-window storage keys. Restore is defensive:
invalid JSON, missing files, and binary files are skipped or reopened as plain text
rather than breaking the window.

Session restore never overwrites a file. It reconstructs editor buffers from saved
text and marks them dirty only when they differ from disk.

## Measurement and Latency

CodeMirror measures layout when fonts or container sizes change. Talos coalesces those
requests with animation frames and avoids measurement inside keystroke handlers. Panel
toggles, side-pane changes, editor font changes, and word-wrap changes are the events
that request measurement; typing is not.

## Chapter Summary

The document model is conservative: keep enough state to restore the user's place,
detect conflicts before writing, and never lose work to a shutdown or a failed save.
That conservatism is what makes the rest of the editor safe to extend.
""",
    },
    {
        "id": "language-intelligence",
        "title": "Language Intelligence",
        "deck": (
            "Three honest layers: syntax, local checks, and a real LSP client that "
            "starts only when a configured server is installed."
        ),
        "markup": """
## The Three Layers

Language intelligence in Talos is not one system. It is three systems with different
guarantees.

| Layer | Source | Availability | Claims |
|---|---|---|---|
| Syntax | CodeMirror language packages | Bundled | Highlighting, bracket matching, folding, indentation |
| Local checks | Talos parser nodes and pattern rules | Always | JSON syntax errors, TODO markers, configured pattern rules |
| Semantic intelligence | Language server over stdio | Only if installed | Diagnostics, completion, hover, definition, formatting where advertised |

Keeping the layers separate prevents a common failure: showing a green "language ready"
badge because a parser loaded, while no semantic analysis exists.

## Syntax and Outline

Syntax support is loaded by file name through CodeMirror language data. The outline and
symbol picker use the syntax tree for Python, JavaScript, JSX, TypeScript, and TSX. For
other languages the outline says that no symbol parser is configured; it does not
invent symbols.

## Local Diagnostics

Local checks run in a CodeMirror linter with a 500 ms delay. They combine:

- parser error nodes (for example invalid JSON),
- TODO/FIXME/HACK/XXX markers found only inside comments,
- user-configured pattern rules applied with comment and string masking.

The Problems panel, gutter markers, inline underlines, and the severity meter all read
the same merged diagnostic list.

## The Language Server Client

The Rust backend spawns a server only when the language configuration names a command
and that executable is found on `PATH`. The frontend speaks LSP over framed JSON-RPC.

@@flow:talos-lsp-session

Supported editor features are negotiated, not assumed. Talos checks the server's
`initialize` result for completion, hover, definition, and formatting providers. A
server that advertises none of them is reported as diagnostics-only.

| Feature | Client method | UI surface |
|---|---|---|
| Completion | `textDocument/completion` | `Ctrl+Space` completion list |
| Hover | `textDocument/hover` | Hover tooltip after 350 ms |
| Definition | `textDocument/definition` | `F12` and command palette |
| Formatting | `textDocument/formatting` | `Shift+Alt+F` |
| Diagnostics | `textDocument/publishDiagnostics` | Gutter, underlines, Problems |

## Document Synchronisation

On open, Talos sends `textDocument/didOpen` with the full text. On change, it sends a
debounced full-text `textDocument/didChange` rather than incremental ranges. Full text
is simpler to keep correct across undo, multi-cursor edits, and external reloads; the
cost is bandwidth on very large files, which is acceptable for a local stdio pipe.

When the document changes, previously received server diagnostics are cleared until the
server reports again. This prevents underlines from being painted at stale offsets. The
local checks continue to update immediately.

@@flow:talos-diagnostics

## Honest Status Text

The Problems empty state explains the current situation. Examples:

- "No language server is configured for this file."
- "Rust language server 'rust-analyzer' is not installed on this machine."
- "Rust language server (rust-analyzer) is connected. Server-provided completion,
  hover, go to definition, formatting are available, plus diagnostics."

The wording is generated from the real configuration and the real capability response.

## Protocol Boundaries Talos Refuses

Talos answers server requests conservatively. It does not apply arbitrary workspace
edits from a language server, and it does not pretend to implement workspace
configuration. When a server asks for an edit, Talos replies that the edit was not
applied and explains why. File changes remain explicit user actions.

## Performance Rules

- Completion is on demand (`activateOnTyping` is false) so typing never waits on a server.
- Hover waits 350 ms before requesting.
- Document sync is debounced and skipped when no server is active.
- Diagnostics are bounded before rendering.
- Server output is drained continuously so a noisy server cannot block on stderr.
- Sessions are stopped when the language changes or the server exits.

## What Is Still Missing

Talos does not implement references, rename, signature help, code actions, inlay hints,
or debugging. Those are not advertised. A future increment must add both the protocol
adapter and honest capability reporting before the UI mentions them.

## Chapter Summary

Language intelligence is strongest when it is layered and candid. Talos gives every
file syntax and local checks, and gives semantic features only to files whose installed
server actually provides them.
""",
    },
    {
        "id": "workspace",
        "title": "Workspace, Explorer, and Search",
        "deck": (
            "A bounded scan, a virtualized tree, and a search worker that keeps the "
            "UI responsive on large repositories."
        ),
        "markup": """
## Workspace Root

A workspace is a directory chosen by the user. Talos remembers recent workspaces,
restores the last one per window, and can open a folder in a new window. All
Explorer-facing subsystems share one policy: scan, watcher, metadata, and search must
agree on exclusions, hidden files, and ignored files, or the tree will show entries that
search cannot find.

## Scan Policy

@@flow:talos-workspace-scan

The scanner walks directories in bounded batches and applies:

- user exclusions,
- hidden-file policy,
- ignore-file policy (including `.gitignore` semantics),
- safety limits on depth and entry count.

Each entry carries a language id resolved through the language registry. The tree is
virtualized, so rendering cost tracks visible rows rather than total files.

## Explorer Behavior

| Action | Behavior |
|---|---|
| Single click | Select and show metadata |
| Double click / Enter | Open file or expand folder |
| Rename | Validated path rename with rollback on failure |
| New file / folder | Created inside the workspace boundary only |
| Drag and drop | Moves entries with path validation |
| Context menu | Open, reveal, rename, duplicate, delete, ignore |

Path validation rejects absolute paths, parent traversal, and paths that escape the
workspace root. This is enforced in the backend, not only in the UI.

## Quick Open and Find in Files

Quick Open filters workspace paths with a small, fast index. Find in Files runs in a
worker and returns bounded results with path, line, and preview. Search never blocks the
editor; results stream into the panel and remain cancellable.

The backend search re-validates paths against the current workspace snapshot. A stale
frontend path cannot make the backend read outside the root.

## File Watcher

The watcher reports changed paths to the webview. Refresh is coalesced so a large Git
checkout does not trigger thousands of tree rebuilds. Watcher errors are surfaced as a
non-fatal message; the workspace remains usable and can be refreshed manually.

## Metadata and Language Detection

File metadata includes size, modified time, and detected language. Language detection
uses the same registry as run and LSP configuration, so a file's displayed language,
its run command, and its server config cannot drift apart.

## Large Repository Tactics

- Virtualize the tree; do not build one DOM row per file.
- Debounce refresh and search input.
- Cap search results and report truncation.
- Keep scanning off the UI thread.
- Avoid full-text search in the renderer.
- Prefer explicit refresh over aggressive polling.

## Chapter Summary

The workspace is a policy engine disguised as a file tree. Its quality depends on
consistency: one policy for scanning, watching, metadata, and search, enforced again in
the backend for every privileged operation.
""",
    },
    {
        "id": "source-control",
        "title": "Source Control with Git CLI",
        "deck": (
            "Talos orchestrates Git; it does not reimplement it. Every network and "
            "history operation is explicit."
        ),
        "markup": """
## Why CLI-Only

Git's object model, index, and conflict behavior are subtle. A partial reimplementation
creates repositories that work in Talos and fail everywhere else. Talos instead shells
out to the user's Git and displays Git's own results.

## Command Surface

| Action | Command shape |
|---|---|
| Status | `git status --porcelain=v2 --branch` |
| Diff (working tree) | `git diff --no-ext-diff --` |
| Diff (staged) | `git diff --cached --no-ext-diff --` |
| Stage | `git add --literal-pathspecs -- <paths>` |
| Unstage | `git restore --staged -- <paths>` |
| Commit | `git commit -m <message> -- <paths>` |
| Fetch | `git fetch --prune` |
| Pull | `git pull --ff-only` (reported honestly if it cannot fast-forward) |
| Push | `git push` |
| Branches | `git for-each-ref` and checkout |
| Log | `git log` with a bounded format |

Commands run with `GIT_TERMINAL_PROMPT=0` so a credential prompt cannot hang the
backend. Authentication that needs interaction is the user's terminal job, not a silent
UI freeze.

## Repository-Relative Paths

Git status reports paths relative to the repository root, not the workspace root. A
workspace can be a subdirectory of a repository. Talos resolves the repository top level
and converts every path relative to it before staging, diffing, or discarding. This is
the single most important correctness rule in Source Control.

@@flow:talos-git

## Staging and Committing

The Source Control view groups changes into staged, unstaged, untracked, and conflicted
sets. Users select paths explicitly. Commit requires a message and stages only the
selected paths. Empty commits are refused with Git's own explanation.

## Diffs

Diffs are read-only text with syntax-neutral coloring. Binary files are labeled rather
than decoded. Large diffs are bounded; the view reports truncation instead of freezing.

## Safety Rules

- Never run destructive commands without an explicit user action.
- Never discard untracked work through a bulk "clean" without confirmation.
- Use literal pathspecs so filenames with glob characters are handled exactly.
- Reject absolute and traversal paths before they reach Git.
- Report stderr and exit codes verbatim.

## Failure Modes

| Failure | Talos response |
|---|---|
| Not a repository | Clear message; no partial UI state |
| Git missing | Report the missing executable |
| Merge conflict | Group conflicted files; do not auto-resolve |
| Auth required | Non-interactive failure with Git's message |
| Detached HEAD | Show branch state; push reports the real error |
| Nested workspace | Resolve to repository top level for paths |

## Chapter Summary

Source Control is a thin, careful adapter over a mature tool. Its value is correct path
handling, explicit actions, non-interactive safety, and faithful error reporting.
""",
    },
    {
        "id": "terminal-runtimes",
        "title": "Terminal, Runtimes, and Execution",
        "deck": (
            "A real PTY for bash, explicit run commands for installed toolchains, "
            "and temporary outputs that never pollute source folders."
        ),
        "markup": """
## The Integrated Terminal

The desktop terminal is a real pseudo-terminal. Talos owns the master side and spawns
bash on the slave side. Output streams to the webview; input and resize are forwarded
back. On Windows the shell falls back to the platform command processor.

Talos deliberately starts bash on Unix rather than the user's `$SHELL`. The login shell
remains the user's choice, but the integrated terminal has a stable, predictable shell.

| Concern | Implementation |
|---|---|
| Process | `portable-pty` session |
| Output | `talos://terminal-output` events |
| Input | `terminal_write` command |
| Resize | Debounced `ResizeObserver`, sent only on changed columns/rows |
| Close | Explicit session close and cleanup |
| Android | Inert stubs; no desktop terminal |

## Running Code

@@flow:talos-run

Run configuration lives in `languages/*.json`:

```json
{
  "id": "python",
  "name": "Python",
  "extensions": [".py"],
  "lsp": { "command": "pylsp", "args": [] },
  "run": "python3 {file}",
  "build": null
}
```

`{file}` is replaced with a safely quoted path. `{output}` is replaced with a unique
path inside the managed temporary directory. Compiled languages must write there, never
beside source files.

## Interactive Runs

Interactive runs keep stdin open so `input()`, prompts, and REPLs work. Output is
streamed as it arrives and the exit code is reported separately. Unsaved source is
written to a managed temporary directory, executed, and cleaned up; it is never written
next to the original file.

## Language Resolution

Talos resolves a language in this order:

1. bundled language directories (including resource and standalone asset paths),
2. enabled extension language configs,
3. an explicit language id for unsaved source.

A missing language produces a message that names the file or language and suggests
adding a config or installing a language extension.

## AppImage Environment Cleanup

AppImage runtimes export mount-specific variables such as `APPDIR`, `APPIMAGE`,
`LD_LIBRARY_PATH`, and Python paths. When Talos launches a user program, those variables
are removed if they point into the AppImage mount, so the child sees the normal system
toolchain rather than the bundled runtime.

## Toolchain Reality

| Language | Run works when | Notes |
|---|---|---|
| Python | `python3` installed | Interactive stdin supported |
| JavaScript | `node` installed | `.js`, `.mjs` |
| Bash | bash installed | Direct shell execution |
| C / C++ | `gcc` / `g++` installed | Builds to `{output}` |
| Java | `java` / `javac` installed | Compile then run |
| Rust | `cargo` / `rustc` installed | Build configuration dependent |
| Ruby | `ruby` installed | Direct execution |
| Perl | `perl` installed | Direct execution |
| Make | `make` installed | Uses project Makefile |
| Zsh | `zsh` installed | Direct execution |

Run not working for another language is usually a missing toolchain, not a Talos
failure. The error text should make that distinction obvious.

## Process Cleanup

Every run owns its children. On exit, temporary directories are removed, active stdin
handles are dropped, and the event stream is closed. A window close must not leave an
orphaned child process attached to a dead webview.

## Chapter Summary

Execution is intentionally boring: a real terminal, explicit command templates,
managed temporary files, streamed output, and honest toolchain errors.
""",
    },
    {
        "id": "canvas",
        "title": "Talos Canvas",
        "deck": (
            "A local image workspace with layers, non-destructive history, precise "
            "tools, and export that never depends on a network service."
        ),
        "markup": """
## Purpose

Talos Canvas is an embedded image editor for screenshots, diagrams, annotations, and
visual assets used in documentation. It is not a replacement for a full raster suite;
it is a fast local surface that avoids leaving the IDE.

## Model

| Concept | Meaning |
|---|---|
| Stage | The visible canvas with zoom and pan |
| Layer | An independently editable image or annotation layer |
| Tool | The active operation: select, crop, pan, zoom, brush, eraser, line, rectangle, ellipse, arrow, triangle, star, polygon, callout, highlight, measure, eyedropper, text |
| History | Snapshot-based undo and redo |
| Export | PNG or JPEG with quality and scale options |

## Editing Pipeline

@@flow:talos-canvas

Operations apply to the active layer. Destructive operations push a history snapshot
first, so undo remains predictable. The stage re-fits on resize while in fit mode;
manual zoom is preserved.

## Tools and Precision

- Selection and crop use integer pixel bounds after transformation.
- Brush size, color, and opacity are explicit controls.
- Shape tools preview before commit.
- Text uses the local font stack and rasterizes on export.
- Measurement reports pixel distance.
- Eyedropper samples the composited stage.

## Performance

The stage is a single rendered surface, not one DOM node per shape. Pointer events are
coalesced to animation frames. Large images are bounded by the available canvas size;
export reports failure rather than producing corrupt output.

## Export and Save

Export writes a new file chosen by the user. It does not overwrite the source image
unless the user explicitly selects the same path. Format, quality, and scale are shown
before writing.

## Failure Modes

| Failure | Response |
|---|---|
| Unsupported image | Clear message; no partial stage |
| Canvas too large | Report limit; offer fit or scale |
| Export write denied | Report path and error |
| History exhausted | Oldest snapshots dropped; editing continues |

## Chapter Summary

Canvas is a focused local tool: layers, exact tools, bounded history, and explicit
export. It earns its place by keeping visual work inside the offline editor.
""",
    },
    {
        "id": "calc",
        "title": "Talos Calc",
        "deck": (
            "Expression evaluation with programmer and unit modes, implemented "
            "locally and bounded in both input and display."
        ),
        "markup": """
## Purpose

Talos Calc evaluates expressions without leaving the editor: quick arithmetic, number
base conversion, bit operations, and unit conversion. It is a scratch tool, not a
spreadsheet.

## Modes

| Mode | Input | Output |
|---|---|---|
| Standard | Decimal expressions, functions, parentheses | Decimal result |
| Programmer | Binary, octal, decimal, hexadecimal, bitwise operators | Multi-base result |
| Units | Value plus unit, target unit | Converted value with unit |

## Evaluation Rules

- The parser rejects malformed expressions before evaluation.
- Division by zero and overflow return explicit errors.
- Unit conversion uses a fixed local table; unknown units are reported.
- History is bounded and stored per window.
- The result display is selectable and copyable.

## Layout

The dialog is bounded by viewport width and height. The body scrolls independently, so
a short window never traps the keypad or the result. In compact mode the side panel
stacks below the main keypad.

## Safety and Correctness

Calc never evaluates arbitrary JavaScript. The expression grammar is explicit, which
prevents injection and keeps results deterministic across platforms. Numeric limits are
documented in errors rather than silently wrapping.

## Chapter Summary

Calc is a small, reliable utility. Its value is speed and predictability: parse, compute,
show, copy, close.
""",
    },
    {
        "id": "architecture-observatory",
        "title": "Architecture Explorer and Observatory",
        "deck": (
            "Repository structure as a graph and a tree, plus manifest and size "
            "insights computed locally."
        ),
        "markup": """
## Purpose

Architecture Explorer visualizes how a repository is organized: folders, files,
languages, and components. Observatory adds local insights such as manifest contents and
disk usage by component. It is an orientation tool, not a dependency analyzer or a
security scanner.

## Data Sources

| View | Input |
|---|---|
| Graph | Workspace scan and directory relationships |
| Tree | Same scan, rendered hierarchically |
| Insights | File sizes grouped by component |
| Manifests | Package manifests discovered in the workspace |

All computation is local. No repository content leaves the machine.

## Interaction

- Select a node to inspect metadata and path.
- Expand or collapse folders in the tree.
- Filter by language or component.
- Exclude paths from the graph.
- Resize the window; graph geometry recomputes.

## Performance

Graph rendering reads container dimensions and computes geometry from them. Rendering is
debounced on resize. Large repositories are aggregated rather than drawn node by node.
The details pane is fixed-width and the graph viewport scrolls when necessary.

## Exclusions

Users can exclude generated or vendored directories from the graph. Exclusions affect
visualization and insight totals, not the actual workspace or Git state.

## Honest Limits

Observatory reports what it can see: file sizes, counts, and manifest text. It does not
claim a complete dependency graph, license compliance, vulnerability detection, or build
correctness. Those require dedicated tools and, often, network access.

## Chapter Summary

Architecture Explorer turns a folder tree into an understandable structure. Its value
is orientation, and its honesty is that it stops at local evidence.
""",
    },
    {
        "id": "chronicle",
        "title": "Chronicle Error Memory",
        "deck": (
            "A bounded, redacted, local-only memory of errors and the changes that "
            "followed them, with explicit epistemic labels."
        ),
        "markup": """
## Purpose

Chronicle helps answer: "Have I seen this failure before, and what changed afterward?"
It records observations locally, indexes them for search and timeline views, and links
errors to subsequent changes. It does not claim that a change caused a fix.

## Phase 1 Guarantees

| Guarantee | Implementation |
|---|---|
| Local only | SQLite store on disk; no network calls |
| Bounded | Explicit retention and size limits |
| Redacted | Secrets, tokens, and absolute paths removed before storage |
| Off the UI thread | Indexing and writes run in backend tasks |
| No schema expansion | Reuses existing observation records |
| No new IPC surface | Reuses `chronicle_observe` and existing commands |

## Flow

@@flow:talos-chronicle

## Epistemic Labels

Error-to-change links carry one of three labels:

- **proposed**: a change is temporally near the error but causality is unexamined.
- **inferred**: evidence suggests a relationship, but no verification was performed.
- **verified**: a user or test explicitly confirmed the change addressed the error.

Talos never upgrades a label to "proven" or claims causality. The label is the contract.

## Redaction

Before storage, Chronicle removes or masks:

- bearer tokens, API keys, and password-like assignments,
- home-directory and absolute paths,
- long high-entropy strings that resemble secrets,
- environment values that match secret patterns.

Redaction is best-effort and local. The UI says so rather than promising perfect
secrecy.

## Search and Timeline

Search is local full-text over redacted observations. Timeline groups events by run,
diagnostic burst, and edit sequence. Results show the label and the evidence available,
not a confident verdict.

## Retention

Retention is bounded by count and age. When the limit is reached, low-value records are
dropped before high-value ones. The store never grows without limit, and the user can
clear it.

## What Chronicle Does Not Do

- It does not upload telemetry.
- It does not read arbitrary files for context.
- It does not infer causality without a label.
- It does not require a new database schema for Phase 1.

## Chapter Summary

Chronicle is memory with manners: local, bounded, redacted, and explicit about what it
does and does not know.
""",
    },
    {
        "id": "extensions",
        "title": "Extensions and the Registry",
        "deck": (
            "A checksummed local catalog, explicit permissions, dependency probes, "
            "and rollback for every install."
        ),
        "markup": """
## Catalog Shape

The registry contains extensions and API entries. Extensions are typed by kind:
languages, snippets, templates, themes, icon packs, and tools. The catalog records a
version, description, files, checksums, and requested permissions.

At the time of this edition the catalog contains 145 extensions across 21 language, 47
snippet, 53 template, 14 theme, and 10 icon-pack entries, plus 4 API entries.

## Installation

@@flow:talos-extension-install

Installation is a transaction:

1. Verify the registry entry and every file checksum.
2. Show requested permissions, including process execution when present.
3. Probe declared dependencies offline.
4. Write manifest, state, and language config atomically.
5. Enable the extension and refresh catalogs.
6. On any failure, roll back everything already written.

## Permissions

| Permission | Meaning |
|---|---|
| `process.execution` | The extension may declare run/build commands |
| `filesystem.read` | Reads files through declared surfaces |
| `filesystem.write` | Writes only inside managed extension paths |
| `network` | Present only for explicitly network-facing APIs |

A language extension without process execution approval cannot run code.

## Language Packs

Compiled language packs must write executables to the managed `{output}` path, never
beside the source file. This is enforced in the bundled configs and covered by a
regression assertion.

## Dependency Probing

Dependency checks are offline and side-effect free. Executables are looked up on `PATH`;
Python modules are probed with `importlib.util.find_spec`. Names are validated before
any subprocess runs.

## Rollback and Removal

Every install keeps enough prior state to roll back a failed update. Removal deletes the
manifest, language config, and state entry, and cleans rollback metadata without turning
a successful removal into an error.

## Honest Extension Claims

A language extension provides run configuration. It does not automatically provide
syntax highlighting, diagnostics, completion, formatting, LSP, or debugging. The
manifest text says so explicitly. Those features require the relevant parser, server, or
tool.

## Chapter Summary

Extensions are powerful because they can execute code; that is exactly why installation
is checksummed, permissioned, probed, and reversible.
""",
    },
    {
        "id": "theming-layout",
        "title": "Theming, Layout, and Accessibility",
        "deck": (
            "Tokens, three layout modes, independent editor font scaling, and "
            "focus states that survive real window sizes."
        ),
        "markup": """
## Design Tokens

The interface uses CSS custom properties for colour, spacing, control height, motion,
and shadows. The design-system layer (`app/src/ui/design-system.css`) defines `.tc-*`
components and maps legacy variables onto the same tokens so saved themes keep working.

| Token group | Examples |
|---|---|
| Colour | background, panel, surface, border, text, muted, accent, success, warning, danger |
| Space | 4, 8, 12, 16 px scaled by `--ui-scale` |
| Type | `--font-xs` through `--font-lg`, mono stack for code |
| Control | `--control-height`, `--control-height-sm` |
| Motion | `--transition-fast` (120 ms) |
| Elevation | `--shadow-sm`, `--shadow-md` |

## UI Scale

UI scale supports 100%, 125%, and 150%. Scales below 100% were removed because they
made text blurry and controls cramped; a saved `0.9` migrates to `100%`. Scaling applies
to the shell through `--ui-scale`, not to the CodeMirror editor font, which has its own
setting.

## Layout Modes

@@flow:talos-layout

`app/src/layout.ts` derives Large, Medium, and Compact from both width and height. The
status bar offers Auto/Large/Medium/Compact, stored per window. Auto is the default.

Clamping reserves a minimum editor box. Requested panel and side-pane sizes are stored
separately from the temporarily clamped size, so shrinking a window does not destroy
the user's preferred arrangement.

## Compact Behavior

- Terminal toolbar wraps instead of clipping.
- Chronicle relaxes fixed heights.
- Architecture exclusions become reachable.
- Secondary toolbar actions move into a More menu.
- Canvas re-fits its stage in fit mode.
- Status text wraps rather than disappearing.

## Accessibility and Interaction

| Concern | Rule |
|---|---|
| Focus | Visible `:focus-visible` outline on buttons, inputs, selects, and menu items |
| Disabled | Distinct disabled state, not merely lower opacity on hover |
| Keyboard | All primary actions have a shortcut or a focusable control |
| Contrast | Text and status colours use semantic tokens |
| Motion | Short transitions, no layout-affecting animation |
| Zoom | UI scale up to 150% without clipping |
| Text | No text baked into images; controls have labels or ARIA names |

## Responsive Tests

Static tests cover shared component states and shell expectations. The remaining gap is
a packaged GUI resize matrix across maximised, windowed, narrow, short, high-DPI, and
restart states. That gap is recorded rather than hidden.

## Chapter Summary

A refined interface is a system, not a coat of paint: tokens, modes, clamping, focus,
and motion that stay consistent as the window changes.
""",
    },
    {
        "id": "build-release",
        "title": "Build, Packaging, and Release",
        "deck": (
            "Type checks, tests, desktop bundles, a standalone Windows EXE, and "
            "hashes for every artifact."
        ),
        "markup": """
## Validation Gates

@@flow:talos-release

A release candidate must pass:

```bash
npx tsc --noEmit
npm test
cargo test --workspace
```

Affected clippy checks are run when Rust changes. `cargo fmt --check` is not a gate in
this repository because unrelated pre-existing files are not formatted; that is recorded
rather than silently ignored.

## Linux Build

The Linux artifact is an AppImage built from `app/`:

```bash
APPIMAGE_EXTRACT_AND_RUN=1 npm run tauri build -- --bundles appimage
```

The AppImage may mount read-only bundled files. Save As is offered for those paths
instead of attempting an in-place write.

## Windows Standalone

The Windows build script produces a directory from which only `TalosCrest.exe` needs to
be copied. The script prepares MinGW runtime and WebView2 prerequisites and packages the
executable with embedded assets.

> **Verified boundary.** The standalone EXE is built and hashed on Linux. Actual
> execution on a Windows/WebView2 machine is a separate verification step and is not
> claimed by this Linux build environment.

## Android

Android is a Termux-only experience for Python, JavaScript, C, C++, and Java. Desktop
features such as the PTY terminal and language servers are not part of the Android
surface. Android assets copy the bundled language configs used by the mobile runner.

## Artifact Hashes

Every release records SHA-256 for each artifact. Hashes are the identity of a build;
without them, "same version" is an assumption rather than a fact.

## Release Notes

Release notes state:

- what changed,
- what was verified,
- what remains unverified,
- any migration (for example UI scale `0.9` to `100%`),
- artifact hashes.

## Rollback

Keep the previous artifact and its hash. Rollback is redeploying a known hash, not
rebuilding from a branch and hoping it matches.

## Chapter Summary

Release engineering is evidence management. Build the artifact, test the artifact,
hash the artifact, and say exactly what was and was not verified.
""",
    },
    {
        "id": "security-privacy",
        "title": "Security, Privacy, and Offline Guarantees",
        "deck": (
            "Least privilege between webview and backend, validated paths, checksummed "
            "extensions, and no telemetry."
        ),
        "markup": """
## Threat Model

| Asset | Threat | Control |
|---|---|---|
| User files | Path traversal or unintended overwrite | Backend path validation, revision-aware writes |
| Secrets | Accidental storage or logging | Redaction in Chronicle; no telemetry |
| Execution | Malicious extension commands | Checksums, explicit permissions, dependency probes |
| Network | Silent data exfiltration | Local-first design; explicit network surfaces |
| Process | Orphaned or hung children | Ownership, cleanup, watchdogs |
| Update | Tampered artifact | SHA-256 release hashes |

## The Webview Is Untrusted

The webview cannot read arbitrary paths or spawn processes directly. Every privileged
operation is a Rust command that validates its arguments. Workspace paths are checked
against the root, Git paths are checked for traversal and absolute paths, and extension
names are matched against a strict identifier pattern.

## File Writes

Writes are atomic and revision-aware. Temporary files are created with restrictive
permissions on Unix. Compiled language output goes to a managed temporary directory, not
beside source. Extension writes roll back on failure.

## Command Execution

Run commands come from trusted language configs or explicitly enabled extensions with
process-execution permission. Arguments are quoted per platform, and `{output}` paths are
generated with a nonce rather than derived from user input alone.

## Network Policy

OFFLINE
- Editor, workspace, terminal, Git, runs, Canvas, Calc, Chronicle, and local language
  servers function without network access.
- GitHub integration is explicit and user-initiated.
- There is no telemetry pipeline.
- Dependency checks are local.

## Privacy of Error Memory

Chronicle stores redacted local observations only. It does not upload, and it does not
read unrelated files to enrich records. Retention is bounded and user-clearable.

## Honest Gaps

- Redaction is best-effort, not a guarantee against every secret format.
- A user-installed language server is a third-party process with its own behavior.
- Windows runtime behavior is not verified from the Linux build environment.
- Extension code execution is powerful by design and depends on user approval.

## Chapter Summary

Security here is mostly subtraction: fewer privileges, fewer implicit actions, fewer
network paths, and explicit consent where power is unavoidable.
""",
    },
    {
        "id": "troubleshooting",
        "title": "Troubleshooting Decision Trees",
        "deck": (
            "Fast, honest diagnosis for the failures users actually report: startup, "
            "editor, diagnostics, runs, Git, extensions, layout, and terminals."
        ),
        "markup": """
## How to Use This Chapter

Start at the symptom. Follow the smallest branch that matches. Each branch ends in an
action or an honest limit. Do not skip the "is the tool installed?" question; it resolves
a large share of reports.

## Startup and Window

| Symptom | First check | Then |
|---|---|---|
| Window does not appear | Launch from a terminal to see stderr | Check WebView2 on Windows; check GPU/driver on Linux |
| White or blank webview | Devtools console | Rebuild frontend assets; verify bundled asset path |
| Window restores off-screen | Delete per-window layout keys | Restart; layout clamps to viewport |
| Controls clipped | Status bar layout mode | Switch Compact; report exact size |
| Blurry text | UI scale below 100% removed | Set 100/125/150 |

## Editor and Files

| Symptom | Likely cause | Action |
|---|---|---|
| File opens as plain text | No parser matched | Check extension and language data |
| Save refuses | Disk revision changed | Choose overwrite, reload, or cancel |
| Save As offered unexpectedly | Read-only AppImage path | Choose a writable destination |
| Tab content missing after restart | Session restore skipped invalid entry | Reopen from recents |
| Cursor or gutter misaligned | Stale measurement after font/panel change | Toggle panel or reload; report if reproducible |

## Diagnostics and Language Intelligence

| Symptom | Likely cause | Action |
|---|---|---|
| Only TODO/pattern warnings | No language server active | Read the Problems empty-state text |
| "Language server not installed" | Executable missing on PATH | Install the server named in the message |
| Server starts then exits | Project root or server error | Check stderr; restart with a workspace root |
| Completion shows only snippets | Server lacks completion or is inactive | Verify status text and capability |
| Hover does nothing | Server lacks hover provider | Confirm status line names hover |
| Format does nothing | Server lacks formatting provider | Use an external formatter explicitly |

## Running Code

| Symptom | Likely cause | Action |
|---|---|---|
| "tool not found" | Toolchain missing | Install compiler/interpreter |
| Run works in terminal, not Talos | Different PATH or AppImage env | Launch Talos from a normal shell; check env cleanup |
| Program waits forever | It expects stdin | Use the interactive run path |
| Output file appears beside source | Config missing `{output}` | Fix language config; compiled runs must use `{output}` |

## Git

| Symptom | Likely cause | Action |
|---|---|---|
| "not a repository" | Workspace is not inside a repo | Open the repository root |
| Stage fails on odd filename | Pathspec treated as a glob | Talos uses literal pathspecs; report the exact path |
| Push hangs | Credential prompt | Talos disables terminal prompts; authenticate in a terminal |
| Paths resolve incorrectly | Workspace is a repo subdirectory | Talos uses repository-root-relative paths; verify the repo top level |
| Conflict shown | Merge in progress | Resolve in the terminal; Talos does not auto-resolve |

## Extensions

| Symptom | Likely cause | Action |
|---|---|---|
| Install refused | Checksum mismatch | Do not bypass; re-download the registry |
| Install cancelled | Permission not approved | Approve process execution only if you trust the pack |
| Extension enabled but nothing runs | Dependency missing | Run the dependency check; install the tool |
| Update failed | Partial write | Rollback should restore the prior state; retry |

## Terminal

| Symptom | Likely cause | Action |
|---|---|---|
| "Starting shell…" stuck | Panel too short for the viewport | Enlarge the panel; restart the terminal |
| Output garbled | Resize race | Resize the window once; report if persistent |
| No input accepted | Focus is in another pane | Click the terminal; check session id |
| Terminal absent on Android | Desktop-only feature | Use Termux |

## Layout

| Symptom | Likely cause | Action |
|---|---|---|
| Panel cannot shrink | Clamp reserves editor space | Use Compact or maximize panel |
| Side pane covers editor | Combined pane widths exceed window | Close one pane; layout clamps on resize |
| Chronicle dialog too tall | Short window | Compact mode relaxes fixed height |
| Canvas stage small after resize | Manual zoom preserved | Press Fit |

## Reporting a Defect

Include: exact steps, window size and scale, layout mode, language and toolchain
versions, whether a language server is active, the exact error text, and whether the
problem reproduces after restart. A report with a reproducible sequence and the real
error is worth more than a screenshot alone.
""",
    },
]
