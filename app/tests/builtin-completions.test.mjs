import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import ts from "typescript";
import { mkdtemp, rm, writeFile } from "node:fs/promises";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Transpile into a temp module *inside* the app tree so the bare
// "@codemirror/autocomplete" import resolves through app/node_modules.
const dir = await mkdtemp(resolve(appDir, "tests/.tmp-builtin-"));
const source = await readFile(resolve(appDir, "src/builtin-completions.ts"), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ES2020, target: ts.ScriptTarget.ES2020 },
}).outputText;
const outPath = resolve(dir, "builtin-completions.mjs");
await writeFile(outPath, compiled, "utf8");
const mod = await import(pathToFileURL(outPath).href);
const { builtinCompletionsFor, wordCompletions } = mod;
await rm(dir, { recursive: true, force: true });

test("built-in completions cover the runnable language families", () => {
  const labels = (language) => builtinCompletionsFor(language).map((option) => option.label);
  assert.ok(labels("Python").includes("print"));
  assert.ok(labels("Python").includes("main guard"));
  assert.ok(labels("TypeScript").includes("console.log"));
  assert.ok(labels("Rust").includes("println!"));
  assert.ok(labels("Go").includes("fmt.Println"));
  assert.ok(labels("C++").includes("std::cout"));
  assert.ok(labels("Java").includes("System.out.println"));
  assert.ok(labels("Shell").includes("echo"));
  assert.deepEqual(builtinCompletionsFor("Brainfuck"), []);
});

test("snippet starters are real snippet completions", () => {
  const mainGuard = builtinCompletionsFor("Python").find((option) => option.label === "main guard");
  assert.equal(mainGuard.type, "snippet");
  assert.equal(typeof mainGuard.apply, "function");
});

test("document words rank by frequency and respect the typed prefix", () => {
  const text = "print(printValue) printf printer print printValue other";
  assert.deepEqual(wordCompletions(text, "pri"), ["print", "printValue", "printer", "printf"]);
  // (frequency first, then alphabetical: printer < printf at equal frequency)
  assert.deepEqual(wordCompletions(text, "p"), []);
  assert.deepEqual(wordCompletions(text, "zzz"), []);
});
