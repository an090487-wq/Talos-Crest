import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";
import { EditorState } from "@codemirror/state";
import { languages } from "@codemirror/language-data";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = resolve(appDir, "src/outline.ts");
const source = await readFile(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const outlineModule = { exports: {} };
new Function("require", "module", "exports", compiled)(
  createRequire(sourcePath),
  outlineModule,
  outlineModule.exports
);
const { collectOutline } = outlineModule.exports;

async function outlineFor(languageName, doc) {
  const description = languages.find((language) => language.name === languageName);
  assert.ok(description, `${languageName} language parser is installed`);
  const state = EditorState.create({ doc, extensions: await description.load() });
  return collectOutline(state, languageName, 100);
}

test("Python outline uses parsed classes and methods with navigation ranges", async () => {
  const result = await outlineFor(
    "Python",
    "class Store:\n    def connect(self):\n        pass\n"
  );
  assert.equal(result.supported, true);
  assert.equal(result.complete, true);
  assert.deepEqual(
    result.symbols.map(({ name, kind, depth }) => [name, kind, depth]),
    [
      ["Store", "class", 0],
      ["connect", "function", 1],
    ]
  );
});

test("JavaScript and TypeScript outline declarations from their syntax trees", async () => {
  const javascript = await outlineFor(
    "JavaScript",
    "class Store { connect() {} }\nfunction main() {}\nconst helper = () => 1;"
  );
  assert.deepEqual(
    javascript.symbols.map(({ name, kind }) => [name, kind]),
    [
      ["Store", "class"],
      ["connect", "method"],
      ["main", "function"],
      ["helper", "function"],
    ]
  );

  const typescript = await outlineFor(
    "TypeScript",
    "interface Item { id: string }\nclass Store { connect(): void {} }"
  );
  assert.deepEqual(
    typescript.symbols.map(({ name, kind }) => [name, kind]),
    [
      ["Item", "interface"],
      ["Store", "class"],
      ["connect", "method"],
    ]
  );
});

test("unsupported languages are explicitly reported instead of guessed", () => {
  const state = EditorState.create({ doc: "IDENTIFICATION DIVISION." });
  assert.deepEqual(collectOutline(state, "COBOL"), {
    supported: false,
    complete: false,
    symbols: [],
  });
});

test("regex outline extracts symbols for languages without tree parsers", () => {
  const go = EditorState.create({
    doc: "package main\n\nfunc greet(name string) string {\n\treturn name\n}\n\ntype Greeter struct{}\n",
  });
  const goOutline = collectOutline(go, "Go");
  assert.equal(goOutline.supported, true);
  assert.deepEqual(goOutline.symbols.map((s) => s.name), ["greet", "Greeter"]);

  const rust = EditorState.create({
    doc: "pub fn main() {\n    println!(\"hi\");\n}\n\npub struct Point { x: i32 }\n\nimpl Point {\n    fn norm(&self) -> i32 { 0 }\n}\n",
  });
  const rustOutline = collectOutline(rust, "Rust");
  assert.deepEqual(rustOutline.symbols.map((s) => s.name), ["main", "Point", "Point", "norm"]);

  const lua = EditorState.create({ doc: "local function greet(name)\n  return name\nend\n" });
  assert.deepEqual(collectOutline(lua, "Lua").symbols.map((s) => s.name), ["greet"]);

  const unknown = collectOutline(go, "Brainfuck");
  assert.equal(unknown.supported, false);
});
