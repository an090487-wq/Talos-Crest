import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(resolve(appDir, "src/ai-paste.ts"), "utf8");
const main = readFileSync(resolve(appDir, "src/main.ts"), "utf8");
const terminal = readFileSync(resolve(appDir, "src/terminal.ts"), "utf8");
const shortcuts = readFileSync(resolve(appDir, "src/shortcuts.ts"), "utf8");
const html = readFileSync(resolve(appDir, "index.html"), "utf8");

const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const module = { exports: {} };
new Function("module", "exports", "require", compiled)(module, module.exports, (id) => {
  if (id === "./ui/dialogs") return { closeOtherDialogs: () => {} };
  throw new Error(`Unexpected import: ${id}`);
});
const { stripCodeFences } = module.exports;

test("a single fenced block is inserted without prose or backticks", () => {
  const raw = "Here is the fix:\n```ts\nconst x = 1;\nconsole.log(x);\n```\nDone.";
  assert.equal(stripCodeFences(raw), "const x = 1;\nconsole.log(x);");
});

test("several fenced blocks keep the code and drop explanations", () => {
  const raw = "First:\n```python\nprint(1)\n```\nAnd then:\n```python\nprint(2)\n```";
  assert.equal(stripCodeFences(raw), "print(1)\n\nprint(2)");
});

test("unfenced output is kept, with only surrounding blank lines removed", () => {
  assert.equal(stripCodeFences("\n\nlet a = 1;\n  let b = 2;\n\n"), "let a = 1;\n  let b = 2;");
});

test("Windows line endings and tilde fences are normalised", () => {
  assert.equal(stripCodeFences("~~~js\r\nlet a = 1;\r\n~~~"), "let a = 1;");
});

test("inline backticks are not mistaken for a code fence", () => {
  assert.equal(stripCodeFences("Use `npm test` before committing."), "Use `npm test` before committing.");
});

test("the insert command is available from the terminal and the palette", () => {
  assert.match(main, /id: "edit\.insert-code"[\s\S]{0,240}terminalSafe: true/);
  assert.match(main, /initAiPasteUi\(\{ insert: insertPastedCode \}\);/);
  assert.match(shortcuts, /terminalSafe\?: boolean;/);
  assert.match(shortcuts, /if \(inTerminal && !shortcut\.terminalSafe\) continue;/);
});

test("the dialog and terminal button are wired", () => {
  assert.match(html, /id="ai-paste-dialog"/);
  assert.match(html, /id="ai-paste-code"/);
  assert.match(html, /id="ai-paste-strip"/);
  assert.match(html, /id="btn-terminal-to-editor"/);
  assert.match(terminal, /btn-terminal-to-editor[\s\S]{0,500}insertCode\(selection\);/);
});

test("a successful insert clears the box for the next clipboard read", () => {
  assert.match(source, /hooks\.insert\(text, mode\);[\s\S]{0,120}code\.value = "";/);
});
