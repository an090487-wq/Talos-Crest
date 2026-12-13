import { ensureSyntaxTree, syntaxTree, syntaxTreeAvailable } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";

export interface OutlineSymbol {
  name: string;
  kind: "class" | "function" | "method" | "interface" | "type" | "variable";
  from: number;
  to: number;
  depth: number;
}

export interface OutlineResult {
  supported: boolean;
  complete: boolean;
  symbols: OutlineSymbol[];
}

const supportedLanguages = new Set(["Python", "JavaScript", "JSX", "TypeScript", "TSX"]);

function symbolFromNode(
  node: SyntaxNode,
  state: EditorState,
  language: string,
  depth: number
): OutlineSymbol | null {
  let kind: OutlineSymbol["kind"] | null = null;
  let nameNode: SyntaxNode | null = null;
  if (language === "Python") {
    if (node.name === "ClassDefinition") {
      kind = "class";
      nameNode = node.getChild("VariableName");
    } else if (node.name === "FunctionDefinition") {
      kind = "function";
      nameNode = node.getChild("VariableName");
    }
  } else {
    switch (node.name) {
      case "ClassDeclaration":
        kind = "class";
        nameNode = node.getChild("VariableDefinition");
        break;
      case "FunctionDeclaration":
        kind = "function";
        nameNode = node.getChild("VariableDefinition");
        break;
      case "MethodDeclaration":
        kind = "method";
        nameNode = node.getChild("PropertyDefinition");
        break;
      case "InterfaceDeclaration":
        kind = "interface";
        nameNode = node.getChild("TypeDefinition");
        break;
      case "TypeAliasDeclaration":
      case "EnumDeclaration":
      case "ModuleDeclaration":
      case "NamespaceDeclaration":
        kind = "type";
        nameNode = node.getChild("TypeDefinition") ?? node.getChild("VariableDefinition");
        break;
      case "VariableDeclaration": {
        nameNode = node.getChild("VariableDefinition");
        if (nameNode) {
          kind = node.getChild("ArrowFunction") || node.getChild("FunctionExpression")
            ? "function"
            : "variable";
        }
        break;
      }
    }
  }
  if (!kind || !nameNode) return null;
  const name = state.doc.sliceString(nameNode.from, nameNode.to).trim();
  if (!name) return null;
  return { name, kind, from: nameNode.from, to: nameNode.to, depth };
}

interface RegexSymbolRule {
  pattern: RegExp;
  kind: OutlineSymbol["kind"];
  group?: number;
}

// Line-oriented symbol extraction for languages without a tree parser in
// the supported set. Deliberately conservative patterns (declarations at
// line starts, or after visibility modifiers) to limit false positives;
// bounded to a 200k-char sample like other primary-thread scans.
const REGEX_RULES: Record<string, RegexSymbolRule[]> = {
  Go: [
    { pattern: /^func\s+(?:\([^)]*\)\s*)?(\w+)\s*\(/, kind: "function" },
    { pattern: /^type\s+(\w+)\s+(?:struct|interface|type|func)\b/, kind: "type" },
  ],
  Rust: [
    { pattern: /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:unsafe\s+)?(?:async\s+)?fn\s+(\w+)\s*[(<]/, kind: "function" },
    { pattern: /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait|type)\s+(\w+)/, kind: "type" },
    { pattern: /^\s*impl(?:\s*<[^>]*>)?\s+(?:\w+(?:::\w+)*\s+for\s+)?([\w:]+)/, kind: "class" },
  ],
  Java: [
    { pattern: /^\s*(?:public|private|protected)?\s*(?:final\s+|abstract\s+)?(?:class|interface|enum|record)\s+(\w+)/, kind: "class" },
    { pattern: /^\s*(?:public|private|protected|static|final|abstract|synchronized|)+\s*[\w<>\[\], ?]+\s+(\w+)\s*\([^)]*\)\s*(?:throws[^{;]+)?\{/, kind: "method" },
  ],
  "C#": [
    { pattern: /^\s*(?:public|private|protected|internal)?\s*(?:static\s+|sealed\s+|abstract\s+|partial\s+)*(?:class|interface|enum|record|struct)\s+(\w+)/, kind: "class" },
    { pattern: /^\s*(?:public|private|protected|internal)\s+(?:static\s+|async\s+|override\s+|virtual\s+|abstract\s+)*[\w<>\[\], ?]+\s+(\w+)\s*\([^)]*\)\s*\{/, kind: "method" },
  ],
  C: [
    { pattern: /^\s*(?:struct|union|enum)\s+(\w+)\s*\{/, kind: "type" },
    { pattern: /^[A-Za-z_][\w\s\*]*?\b(\w+)\s*\([^)]*\)\s*\{/, kind: "function" },
  ],
  "C++": [
    { pattern: /^\s*(?:class|struct|union|enum(?:\s+class)?)\s+(\w+)/, kind: "class" },
    { pattern: /^\s*(?:template\s*<[^>]*>\s*)?(?:public|private|protected)?\s*[\w:<>\[\],\*& ]+?\b(\w+)\s*\([^)]*\)\s*(?:const)?\s*\{/, kind: "method" },
  ],
  Ruby: [
    { pattern: /^\s*def\s+self\.(\w+[!?=]?)/, kind: "method" },
    { pattern: /^\s*def\s+(\w+[!?=]?)/, kind: "method" },
    { pattern: /^\s*(?:class|module)\s+([\w:]+)/, kind: "class" },
  ],
  PHP: [
    { pattern: /^\s*(?:final\s+|abstract\s+)?(?:class|interface|trait|enum)\s+(\w+)/i, kind: "class" },
    { pattern: /^\s*(?:public|private|protected|static|final|abstract|\s)*function\s+&?(\w+)\s*\(/i, kind: "method" },
  ],
  Shell: [
    { pattern: /^function\s+([\w-]+)\s*(?:\(\s*\))?\s*\{/, kind: "function" },
    { pattern: /^([\w-]+)\s*\(\s*\)\s*\{/, kind: "function" },
  ],
  Lua: [
    { pattern: /^\s*(?:local\s+)?function\s+([\w.:]+)\s*\(/, kind: "function" },
  ],
  SQL: [
    { pattern: /^\s*CREATE\s+(?:TABLE|VIEW|INDEX|TRIGGER)\s+(?:IF\s+NOT\s+EXISTS\s+)?"?(\w+)"?/i, kind: "type" },
  ],
};

function regexOutline(state: EditorState, language: string): OutlineResult {
  const rules = REGEX_RULES[language];
  if (!rules) return { supported: false, complete: false, symbols: [] };
  const text = state.doc.sliceString(0, Math.min(state.doc.length, 200_000));
  const symbols: OutlineSymbol[] = [];
  let lineStart = 0;
  const lines = text.split("\n");
  for (let lineIndex = 0; lineIndex < lines.length && symbols.length < 2000; lineIndex++) {
    const line = lines[lineIndex];
    for (const rule of rules) {
      const match = rule.pattern.exec(line);
      if (!match) continue;
      const name = match[rule.group ?? 1];
      if (!name || /^(if|for|while|switch|return|sizeof|catch)$/.test(name)) continue;
      const nameOffset = line.indexOf(name, Math.max(0, (match.index ?? 0)));
      const indent = /^ */.exec(line)?.[0].length ?? 0;
      symbols.push({
        name,
        kind: rule.kind,
        from: lineStart + Math.max(0, nameOffset),
        to: lineStart + Math.max(0, nameOffset) + name.length,
        depth: Math.min(3, Math.floor(indent / 4)),
      });
      break;
    }
    lineStart += line.length + 1;
  }
  return {
    supported: true,
    complete: state.doc.length <= 200_000,
    symbols,
  };
}

export function collectOutline(
  state: EditorState,
  language: string,
  timeout = 8
): OutlineResult {
  if (!supportedLanguages.has(language)) {
    return regexOutline(state, language);
  }
  // Prefer the tree the editor already parsed. Only nudge the parser with a
  // small time budget when the document is not covered yet, and fall back to
  // the partial tree instead of blocking the UI waiting for a full parse.
  let tree = syntaxTree(state);
  if (!syntaxTreeAvailable(state, state.doc.length)) {
    tree = ensureSyntaxTree(state, state.doc.length, timeout) ?? tree;
  }

  const symbols: OutlineSymbol[] = [];
  const limit = 2000;
  const visit = (node: SyntaxNode, depth: number, functionDepth: number) => {
    if (symbols.length >= limit) return;
    let symbol = symbolFromNode(node, state, language, depth);
    if (symbol?.kind === "variable" && functionDepth > 0) symbol = null;
    if (symbol) symbols.push(symbol);
    const nextDepth = symbol ? depth + 1 : depth;
    const nextFunctionDepth =
      functionDepth + (symbol?.kind === "function" || symbol?.kind === "method" ? 1 : 0);
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (symbols.length >= limit) break;
      visit(child, nextDepth, nextFunctionDepth);
    }
  };
  visit(tree.topNode, 0, 0);
  return {
    supported: true,
    complete: syntaxTreeAvailable(state, state.doc.length),
    symbols,
  };
}
