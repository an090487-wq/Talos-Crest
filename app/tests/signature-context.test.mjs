import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = resolve(appDir, "src/signature-context.ts");
const compiled = ts.transpileModule(readFileSync(sourcePath, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const moduleRecord = { exports: {} };
new Function("module", "exports", compiled)(moduleRecord, moduleRecord.exports);
const { signatureCallContext } = moduleRecord.exports;

test("detects cursor inside a simple call and reports its paren", () => {
  const text = "foo(bar, ";
  const ctx = signatureCallContext(text, text.length);
  assert.equal(ctx.insideCall, true);
  assert.equal(ctx.openPos, 3);
});

test("closed call is not inside", () => {
  const text = "foo(bar); baz(";
  const ctx = signatureCallContext(text, text.length);
  assert.equal(ctx.insideCall, true);
  assert.equal(ctx.openPos, text.lastIndexOf("("));
  const closed = "foo(bar)";
  assert.equal(signatureCallContext(closed, closed.length).insideCall, false);
});

test("nested calls report the innermost open paren", () => {
  const text = "outer(inner(x, ";
  const ctx = signatureCallContext(text, text.length);
  assert.equal(ctx.openPos, text.indexOf("inner(") + 5);
});

test("parens in strings and comments do not count", () => {
  const text = 'call("not ( a call", /* ( */ 1';
  const ctx = signatureCallContext(text, text.length);
  assert.equal(ctx.insideCall, true);
  assert.equal(ctx.openPos, 4);
  const onlyString = 'x = "(("';
  assert.equal(signatureCallContext(onlyString, onlyString.length).insideCall, false);
  const onlyComment = "// foo(\nbar";
  assert.equal(signatureCallContext(onlyComment, onlyComment.length).insideCall, false);
});

test("brackets alone do not open a call", () => {
  const text = "arr[0] + obj.field";
  assert.equal(signatureCallContext(text, text.length).insideCall, false);
});

test("respects endPos before the end of the string", () => {
  const text = "foo(bar) + baz(";
  const ctx = signatureCallContext(text, "foo(bar)".length);
  assert.equal(ctx.insideCall, false);
});
