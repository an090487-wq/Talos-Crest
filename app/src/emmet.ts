// Small Emmet-style abbreviation expander for HTML (and simple CSS
// declarations). Supports the core grammar used in everyday markup:
//   tag, .class, #id, [attr="value"], {text}, child >, sibling +,
//   repeat *N, and (…) grouping. Unsupported input returns null so the
//   caller can fall through to plain Tab indentation.

interface EmmetNode {
  tag: string;
  id: string;
  classes: string[];
  attrs: Array<[string, string]>;
  text: string;
  children: EmmetNode[];
}

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
  "source", "track", "wbr",
]);

class Parser {
  private index = 0;

  constructor(private readonly input: string) {}

  parse(): EmmetNode[] {
    const nodes = this.parseSequence();
    if (nodes.length === 0 || this.index < this.input.length) return [];
    return nodes;
  }

  private parseSequence(): EmmetNode[] {
    const roots: EmmetNode[] = [];
    let currentList = roots;
    let last: EmmetNode | null = null;
    let expectTerm = false;
    while (this.index < this.input.length) {
      const ch = this.input[this.index];
      if (ch === ">") {
        this.index++;
        if (!last || expectTerm) return [];
        currentList = last.children;
        expectTerm = true;
        continue;
      }
      if (ch === "+") {
        this.index++;
        if (!last || expectTerm) return [];
        expectTerm = true;
        continue;
      }
      if (ch === ")") break;
      const nodes = this.parseTerm();
      if (!nodes) return [];
      currentList.push(...nodes);
      last = nodes[nodes.length - 1] ?? last;
      expectTerm = false;
    }
    return expectTerm ? [] : roots;
  }

  private parseTerm(): EmmetNode[] | null {
    if (this.input[this.index] === "(") {
      this.index++;
      const group = this.parseSequence();
      if (this.input[this.index] !== ")") return null;
      this.index++;
      const repeat = this.parseRepeat();
      if (repeat === null) return null;
      const out: EmmetNode[] = [];
      for (let i = 0; i < repeat; i++) out.push(...structuredClone(group));
      return out;
    }
    const node = this.parseElement();
    if (!node) return null;
    const repeat = this.parseRepeat();
    if (repeat === null) return null;
    const out: EmmetNode[] = [];
    for (let i = 0; i < repeat; i++) {
      const copy = structuredClone(node);
      // $ numbering in ids/classes/text: 1-based repeat index.
      applyNumbering(copy, i + 1);
      out.push(copy);
    }
    return out;
  }

  private parseRepeat(): number | null {
    if (this.input[this.index] !== "*") return 1;
    this.index++;
    const start = this.index;
    while (this.index < this.input.length && /\d/.test(this.input[this.index])) this.index++;
    if (start === this.index) return null;
    const count = Number.parseInt(this.input.slice(start, this.index), 10);
    return count >= 1 && count <= 100 ? count : null;
  }

  private parseElement(): EmmetNode | null {
    let tag = "";
    const tagMatch = /^[a-zA-Z][a-zA-Z0-9-]*/.exec(this.input.slice(this.index));
    if (tagMatch) {
      tag = tagMatch[0].toLowerCase();
      this.index += tagMatch[0].length;
    }
    const node: EmmetNode = { tag: tag || "div", id: "", classes: [], attrs: [], text: "", children: [] };
    let sawSuffix = false;
    for (;;) {
      const ch = this.input[this.index];
      if (ch === "." || ch === "#") {
        const match = /^[.#]([\w$-]+)/.exec(this.input.slice(this.index));
        if (!match) return null;
        sawSuffix = true;
        if (ch === ".") node.classes.push(match[1]);
        else node.id = match[1];
        this.index += match[0].length;
      } else if (ch === "[") {
        const end = this.input.indexOf("]", this.index);
        if (end < 0) return null;
        sawSuffix = true;
        const inner = this.input.slice(this.index + 1, end).trim();
        const attrMatch = /^([\w-]+)(?:\s*=\s*["']?([^"'\]]*)["']?)?$/.exec(inner);
        if (!attrMatch) return null;
        if (attrMatch[1] === "id") node.id = attrMatch[2] ?? "";
        else if (attrMatch[1] === "class") node.classes.push(...(attrMatch[2] ?? "").split(/\s+/).filter(Boolean));
        else node.attrs.push([attrMatch[1], attrMatch[2] ?? ""]);
        this.index = end + 1;
      } else if (ch === "{") {
        const end = this.input.indexOf("}", this.index);
        if (end < 0) return null;
        sawSuffix = true;
        node.text += this.input.slice(this.index + 1, end);
        this.index = end + 1;
      } else {
        break;
      }
    }
    if (!tag && !sawSuffix) return null;
    return node;
  }
}

function applyNumbering(node: EmmetNode, n: number): void {
  const replace = (value: string) => value.replace(/\$+/g, (run) => String(n).padStart(run.length, "0"));
  node.id = replace(node.id);
  node.classes = node.classes.map(replace);
  node.attrs = node.attrs.map(([k, v]) => [k, replace(v)]);
  node.text = replace(node.text);
  for (const child of node.children) applyNumbering(child, n);
}

function renderNode(node: EmmetNode, depth: number): string[] {
  const indent = "\t".repeat(depth);
  const attrs: string[] = [];
  if (node.id) attrs.push(`id="${node.id}"`);
  if (node.classes.length) attrs.push(`class="${node.classes.join(" ")}"`);
  for (const [name, value] of node.attrs) attrs.push(`${name}="${value}"`);
  const open = `<${node.tag}${attrs.length ? " " + attrs.join(" ") : ""}>`;
  if (VOID_TAGS.has(node.tag)) return [`${indent}${open.replace(">", " />")}`];
  const lines: string[] = [];
  if (!node.children.length) {
    lines.push(`${indent}${open}${node.text}</${node.tag}>`);
    return lines;
  }
  lines.push(`${indent}${open}${node.text}`);
  for (const child of node.children) lines.push(...renderNode(child, depth + 1));
  lines.push(`${indent}</${node.tag}>`);
  return lines;
}

/** CSS shorthand: `m10` → `margin: 10px;`-style only for property:value syntax. */
function expandCss(abbreviation: string): string | null {
  const match = /^([a-z-]+):(.+)$/.exec(abbreviation);
  if (!match) return null;
  const value = match[2].replace(/\d+$/, (num) => `${num}px`);
  return `${match[1]}: ${value};`;
}

/**
 * Expands an Emmet-style abbreviation, or returns null when the text is not
 * a supported abbreviation (so callers can fall through to indentation).
 */
export function expandAbbreviation(abbreviation: string): string | null {
  const trimmed = abbreviation.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const css = expandCss(trimmed);
  if (css) return css;
  try {
    const nodes = new Parser(trimmed).parse();
    if (!nodes.length) return null;
    return nodes.flatMap((node) => renderNode(node, 0)).join("\n");
  } catch {
    return null;
  }
}

/** The abbreviation-shaped word immediately before the cursor, or null. */
export function abbreviationBeforeCursor(textBeforeCursor: string): { abbreviation: string; from: number } | null {
  const match = /[A-Za-z0-9_#.[\]{}:>*+()$-]+$/.exec(textBeforeCursor);
  if (!match || match[0].length < 2) return null;
  return { abbreviation: match[0], from: textBeforeCursor.length - match[0].length };
}
