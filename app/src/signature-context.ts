// Pure bracket/string/comment scanner used as the cheap gate before an
// LSP signature-help request: it answers "is the cursor inside a call,
// and where does that call's opening paren sit?" over a plain string
// window ending at the cursor. Kept dependency-free so the rules are
// unit-testable without the editor or a language server.

export interface SignatureCallContext {
  insideCall: boolean;
  /** Offset (within the scanned string) of the innermost unmatched `(`. */
  openPos: number;
}

const CLOSE_TO_OPEN: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

export function signatureCallContext(text: string, endPos: number): SignatureCallContext {
  const limit = Math.max(0, Math.min(text.length, endPos));
  const stack: { ch: string; pos: number }[] = [];
  let quote: string | null = null;
  let lineComment = false;
  let blockComment = false;
  for (let i = 0; i < limit; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (lineComment) {
      if (ch === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      if (ch === "*" && next === "/") {
        blockComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "/" && next === "/") {
      lineComment = true;
      i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      blockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") {
      stack.push({ ch, pos: i });
    } else if (ch === ")" || ch === "]" || ch === "}") {
      const expected = CLOSE_TO_OPEN[ch];
      // Pop through the matching opener if present (tolerates imbalance
      // from partially-typed code); otherwise ignore the stray closer.
      for (let j = stack.length - 1; j >= 0; j--) {
        if (stack[j].ch === expected) {
          stack.length = j;
          break;
        }
      }
    }
  }
  for (let j = stack.length - 1; j >= 0; j--) {
    if (stack[j].ch === "(") {
      return { insideCall: true, openPos: stack[j].pos };
    }
  }
  return { insideCall: false, openPos: limit };
}
