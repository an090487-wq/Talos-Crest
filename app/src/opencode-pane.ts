// OpenCode assistant pane: OpenCode's own web interface embedded in the
// right auxiliary pane. The Rust backend owns a local `opencode serve`
// process (random port + generated password, see ensure_opencode_server);
// this module only points the iframe at it and narrates the loading
// state. There is deliberately no Talos-drawn chrome around it — the
// interface is OpenCode's, docked like a native chat panel.

import { invoke } from "@tauri-apps/api/core";

export interface OpenCodePaneOptions {
  cwd?: string | null;
  reportError?: (error: unknown) => void;
}

function setPlaceholder(title: string, detail: string): void {
  const root = document.getElementById("opencode-placeholder");
  if (!root) return;
  root.classList.remove("hidden");
  const titleEl = root.querySelector(".opencode-placeholder-title");
  if (titleEl) titleEl.textContent = title;
  const detailEl = document.getElementById("opencode-placeholder-detail");
  if (detailEl) detailEl.textContent = detail;
}

function hidePlaceholder(): void {
  document.getElementById("opencode-placeholder")?.classList.add("hidden");
}

let opening: Promise<void> | null = null;
// Set once the iframe has been handed its URL. Tracked explicitly instead
// of inspecting frame.src: that property reflects the original attribute
// value, not the post-redirect URL, so it cannot distinguish "connected"
// from "still holding a single-use connect link".
let navigated = false;

export async function openOpenCodePane(options: OpenCodePaneOptions = {}): Promise<void> {
  const frame = document.getElementById("opencode-frame") as HTMLIFrameElement | null;
  if (!frame) return;
  // Already navigated into the web app: reopening is instant and must not
  // touch the iframe again. The backend injects the session cookie into
  // the webview and returns the plain app URL, so no single-use pairing
  // link is ever navigated to — reloading or reopening the pane can no
  // longer land on "pairing link expired or already used".
  if (navigated) {
    hidePlaceholder();
    return;
  }
  // Single-flight: concurrent opens must not race to navigate the iframe.
  opening ??= openOpenCodePaneInner(frame, options).finally(() => {
    opening = null;
  });
  return opening;
}

async function openOpenCodePaneInner(
  frame: HTMLIFrameElement,
  options: OpenCodePaneOptions,
): Promise<void> {
  setPlaceholder("OpenCode", "Starting…");
  try {
    const url = await invoke<string>("ensure_opencode_server", { root: options.cwd ?? null });
    frame.onload = () => hidePlaceholder();
    frame.src = url;
    navigated = true;
  } catch (error) {
    const message = String(error);
    if (message.includes("not installed")) {
      setPlaceholder(
        "OpenCode",
        "OpenCode is not installed yet. Install it from opencode.ai/docs, then reopen this pane.",
      );
    } else {
      setPlaceholder("OpenCode", `Could not start OpenCode. ${message}`);
    }
    options.reportError?.(error);
  }
}
