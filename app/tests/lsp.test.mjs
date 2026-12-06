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
      return nodeRequire(id);
    },
    module,
    module.exports
  );
  return module.exports;
}

const lsp = loadTs("src/lsp.ts");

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
