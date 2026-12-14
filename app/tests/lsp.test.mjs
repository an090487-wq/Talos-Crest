import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";
import { Text } from "@codemirror/state";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function loadTs(relativePath) {
  const sourcePath = resolve(appDir, relativePath);
  const compiled = ts.transpileModule(readFileSync(sourcePath, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const module = { exports: {} };
  const nodeRequire = createRequire(sourcePath);
  new Function("require", "module", "exports", compiled)(
    (id) => {
      if (id === "@tauri-apps/api/core") return { invoke: async () => null };
      if (id === "@tauri-apps/api/event") return { listen: async () => () => {} };
      if (id === "./signature-context") return loadTs("src/signature-context.ts");
      return nodeRequire(id);
    },
    module,
    module.exports
  );
  return module.exports;
}

const lsp = loadTs("src/lsp.ts");

test("semantic token deltas decode relative quintuples", () => {
  const tokens = lsp.decodeSemanticTokens([
    0, 0, 6, 15, 0,
    0, 7, 5, 13, 1,
    2, 3, 4, 12, 0,
  ]);
  assert.deepEqual(tokens, [
    { line: 0, startChar: 0, length: 6, typeIndex: 15, modifiers: 0 },
    { line: 0, startChar: 7, length: 5, typeIndex: 13, modifiers: 1 },
    { line: 2, startChar: 3, length: 4, typeIndex: 12, modifiers: 0 },
  ]);
  assert.deepEqual(lsp.decodeSemanticTokens([]), []);
});

test("workspace edit normalization merges changes and documentChanges", () => {
  const edits = lsp.normalizeWorkspaceEdit({
    changes: { "file:///ws/a.ts": [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, newText: "x" }] },
    documentChanges: [{ textDocument: { uri: "file:///ws/b.ts" }, edits: [{ range: { start: { line: 1, character: 2 }, end: { line: 1, character: 3 } }, newText: "y" }] }],
  });
  assert.equal(edits.length, 2);
  assert.equal(edits[0].path.endsWith("a.ts"), true);
  assert.equal(edits[1].edits[0].newText, "y");
  assert.deepEqual(lsp.normalizeWorkspaceEdit(null), []);
});

test("LSP positions round-trip through CodeMirror offsets", () => {
  const doc = Text.of(["alpha", "  beta"]);
  assert.deepEqual(lsp.offsetToLspPosition(doc, 8), { line: 1, character: 2 });
  assert.equal(lsp.lspPositionToOffset(doc, { line: 1, character: 2 }), 8);
  assert.equal(lsp.lspPositionToOffset(doc, { line: 99, character: 99 }), doc.length);
});

test("LSP diagnostics preserve severity, source, and document ranges", () => {
  const doc = Text.of(["const value = 1;", "missing;"]);
  const diagnostics = lsp.lspDiagnosticsToCm(
    doc,
    [{
      range: {
        start: { line: 1, character: 0 },
        end: { line: 1, character: 7 },
      },
      severity: 2,
      message: "Undefined symbol",
      source: "typescript",
    }],
    "language server",
  );
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].severity, "warning");
  assert.equal(diagnostics[0].source, "typescript");
  assert.equal(doc.sliceString(diagnostics[0].from, diagnostics[0].to), "missing");
});

test("file URIs and local paths round-trip", () => {
  assert.equal(lsp.pathToUri("/tmp/demo.ts"), "file:///tmp/demo.ts");
  assert.equal(lsp.uriToPath("file:///tmp/demo.ts"), "/tmp/demo.ts");
  assert.equal(lsp.uriToPath("https://example.com/demo.ts"), null);
});

test("hover content accepts strings, markup objects, and arrays", () => {
  assert.equal(lsp.lspHoverText("Plain text"), "Plain text");
  assert.equal(lsp.lspHoverText({ language: "typescript", value: "const x: number" }),
    "```typescript\nconst x: number\n```");
  assert.equal(
    lsp.lspHoverText(["first", { kind: "markdown", value: "second" }]),
    "first\n\nsecond",
  );
});

test("completion snippets remove LSP placeholder syntax", () => {
  assert.equal(lsp.snippetToPlainText("console.${1:log}($2)"), "console.log()");
});
