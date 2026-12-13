// Insert code produced outside the editor (for example an Ollama answer in the
// integrated terminal) directly into the active file. The dialog owns no editor
// state: main.ts passes an insert callback so clipboard paste, the terminal
// "→ Editor" button, and the command palette all share one verified path.

import { closeOtherDialogs } from "./ui/dialogs";

export type AiPasteMode = "cursor" | "replace-document" | "new-file";

export interface AiPasteHooks {
  insert: (text: string, mode: AiPasteMode) => void;
  report?: (message: string) => void;
}

let hooks: AiPasteHooks | null = null;
let initialized = false;

const copy = (message: string): void => {
  hooks?.report?.(message);
};

function element<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/**
 * Remove Markdown code fences (and the prose around them) from model output.
 * Ollama often answers with “Here is the fix:\n```ts\n…\n```”, which would
 * otherwise paste the explanation and backticks into the file.
 */
export function stripCodeFences(raw: string): string {
  const text = raw.replace(/\r\n?/g, "\n");
  const fenced = /^[ \t]*(?:`{3,}|~{3,})[^\n]*\n([\s\S]*?)^[ \t]*(?:`{3,}|~{3,})[ \t]*$/gm;
  const blocks: string[] = [];
  for (let match = fenced.exec(text); match; match = fenced.exec(text)) {
    blocks.push(match[1].replace(/\n+$/, ""));
  }
  if (blocks.length) return blocks.join("\n\n");
  return text.replace(/^\n+/, "").replace(/\n+$/, "");
}

function setStatus(message: string): void {
  const status = element<HTMLElement>("ai-paste-status");
  if (status) status.textContent = message;
}

function currentCode(): string {
  const code = element<HTMLTextAreaElement>("ai-paste-code");
  if (!code) return "";
  const raw = code.value.replace(/\r\n?/g, "\n");
  const strip = element<HTMLInputElement>("ai-paste-strip")?.checked ?? true;
  return strip ? stripCodeFences(raw) : raw;
}

function insert(mode: AiPasteMode): void {
  const text = currentCode();
  if (!text.trim()) {
    setStatus("Paste or type some code first.");
    element<HTMLTextAreaElement>("ai-paste-code")?.focus();
    return;
  }
  if (
    mode === "replace-document" &&
    !window.confirm("Replace the entire contents of the active file with this code?")
  ) {
    return;
  }
  if (!hooks) {
    setStatus("The editor is still starting. Try again in a moment.");
    return;
  }
  hooks.insert(text, mode);
  const code = element<HTMLTextAreaElement>("ai-paste-code");
  if (code) code.value = "";
  element<HTMLDialogElement>("ai-paste-dialog")?.close();
  copy(
    mode === "new-file"
      ? "Pasted code into a new file."
      : mode === "replace-document"
        ? "Replaced the active file with pasted code."
        : "Inserted pasted code at the cursor.",
  );
}

async function fillFromClipboard(automatic = false): Promise<void> {
  const code = element<HTMLTextAreaElement>("ai-paste-code");
  if (!code) return;
  try {
    if (!navigator.clipboard?.readText) throw new Error("Clipboard API unavailable");
    const text = await navigator.clipboard.readText();
    if (text && text.trim()) {
      code.value = text.replace(/\r\n?/g, "\n");
      setStatus("Read code from the clipboard.");
      code.focus();
      code.select();
      return;
    }
    if (!automatic) setStatus("The clipboard is empty. Press Ctrl+V in the box to paste.");
  } catch {
    if (!automatic) {
      setStatus("Clipboard access was blocked — click the box and press Ctrl+V to paste.");
      code.focus();
    }
  }
}

export function initAiPasteUi(next: AiPasteHooks): void {
  hooks = next;
  if (initialized) return;
  const dialog = element<HTMLDialogElement>("ai-paste-dialog");
  if (!dialog) return;
  initialized = true;

  element("ai-paste-close")?.addEventListener("click", () => dialog.close());
  element("ai-paste-read")?.addEventListener("click", () => void fillFromClipboard(false));
  element("ai-paste-replace")?.addEventListener("click", () => insert("replace-document"));
  element("ai-paste-newfile")?.addEventListener("click", () => insert("new-file"));
  // "Insert at cursor" is a submit button; handling only the form submit avoids
  // inserting twice (click + submit) when the dialog closes.
  element("ai-paste-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    insert("cursor");
  });

  const code = element<HTMLTextAreaElement>("ai-paste-code");
  code?.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dialog.close();
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      insert("cursor");
    }
  });

  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}

export function openAiPasteDialog(seed?: string): void {
  const dialog = element<HTMLDialogElement>("ai-paste-dialog");
  const code = element<HTMLTextAreaElement>("ai-paste-code");
  if (!dialog) return;
  if (seed !== undefined) code && (code.value = seed);
  setStatus("Paste Ollama output, then insert it at the cursor. Code fences are removed.");
  closeOtherDialogs("ai-paste-dialog");
  if (!dialog.open) dialog.showModal();
  if (seed === undefined && code && !code.value.trim()) void fillFromClipboard(true);
  code?.focus();
}
