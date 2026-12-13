import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = resolve(appDir, "src/change-verification.ts");
const source = await readFile(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const moduleRecord = { exports: {} };
new Function("require", "module", "exports", compiled)(
  createRequire(sourcePath),
  moduleRecord,
  moduleRecord.exports
);
const {
  computeDelta,
  diagnosticsSignature,
  formatDeltaEvidence,
  hashText,
  makeBaseline,
  summarizeDelta,
} = moduleRecord.exports;

const row = (line, message, severity = "error", source = "Talos: test") => ({
  line,
  column: 1,
  severity,
  source,
  message,
});

test("hash and signature are stable and order-insensitive", () => {
  assert.equal(hashText("hello"), hashText("hello"));
  assert.notEqual(hashText("hello"), hashText("hellx"));
  const rows = [row(3, "second"), row(1, "first")];
  assert.equal(diagnosticsSignature(rows), diagnosticsSignature([...rows].reverse()));
  assert.notEqual(diagnosticsSignature(rows), diagnosticsSignature([row(9, "first")]));
});

test("delta separates fixed, introduced, and unchanged diagnostics", () => {
  const before = [row(1, "gone"), row(5, "kept"), row(9, "alsogone")];
  const after = [row(2, "kept"), row(7, "brand new")];
  const delta = computeDelta(before, after);
  assert.deepEqual(delta.fixed.map((r) => r.message), ["gone", "alsogone"]);
  assert.deepEqual(delta.introduced.map((r) => r.message), ["brand new"]);
  assert.equal(delta.unchangedCount, 1);
  assert.match(summarizeDelta(delta), /fixed 2 · introduced 1 · 1 unchanged/);
});

test("moving a diagnostic to another line is not a fix plus a new bug", () => {
  const delta = computeDelta([row(1, "same issue")], [row(42, "same issue")]);
  assert.deepEqual(delta.fixed, []);
  assert.deepEqual(delta.introduced, []);
  assert.equal(delta.unchangedCount, 1);
});

test("duplicate identities are matched as a multiset", () => {
  const before = [row(1, "dup"), row(2, "dup")];
  const after = [row(3, "dup")];
  const delta = computeDelta(before, after);
  assert.equal(delta.fixed.length, 1);
  assert.equal(delta.introduced.length, 0);
  assert.equal(delta.unchangedCount, 1);
});

test("baseline captures doc hash and rows; evidence is bounded and signed", () => {
  const baseline = makeBaseline("const x = 1;\n", [row(1, "gone")], 1234);
  assert.equal(baseline.docHash, hashText("const x = 1;\n"));
  assert.equal(baseline.capturedAt, 1234);
  const delta = computeDelta(baseline.rows, [row(1, "new")]);
  const bounded = formatDeltaEvidence(delta, 40);
  assert.ok(bounded.length <= 60);
  assert.match(bounded, /truncated/);
  const evidence = formatDeltaEvidence(delta, 500);
  assert.match(evidence, /\+ \[error\] line 1: new/);
  assert.match(evidence, /- \[error\] line 1: gone/);
});
