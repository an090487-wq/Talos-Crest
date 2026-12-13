import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = resolve(appDir, "src/run-diagnostics.ts");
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
const { parseCompilerDiagnostics } = moduleRecord.exports;

test("gcc/clang locations with columns parse to structured diagnostics", () => {
  const found = parseCompilerDiagnostics(
    "/work/main.c:12:5: error: expected ';' before '}' token\n" +
    "/my dir/main.c:3:9: warning: unused variable 'x' [-Wunused-variable]\n"
  );
  assert.equal(found.length, 2);
  assert.deepEqual(found[0], {
    path: "/work/main.c", line: 12, column: 5, severity: "error",
    message: "expected ';' before '}' token",
  });
  assert.equal(found[1].path, "/my dir/main.c");
  assert.equal(found[1].severity, "warning");
});

test("javac line-only locations parse", () => {
  const found = parseCompilerDiagnostics("Main.java:7: error: ';' expected\n1 error\n");
  assert.equal(found.length, 1);
  assert.equal(found[0].line, 7);
  assert.equal(found[0].column, 1);
  assert.equal(found[0].severity, "error");
});

test("Rust long-format headlines attach to their --> location", () => {
  const found = parseCompilerDiagnostics(
    "error[E0308]: mismatched types\n  --> src/main.rs:4:18\n   |\n4  |     let x: i32 = \"hi\";\n"
  );
  assert.equal(found.length, 1);
  assert.deepEqual(found[0], {
    path: "src/main.rs", line: 4, column: 18, severity: "error", message: "mismatched types",
  });
});

test("Rust headlines without a location still surface as problems", () => {
  const found = parseCompilerDiagnostics("warning: unused variable: `y`\n2 warnings emitted\n");
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, "warning");
  assert.equal(found[0].path, null);
});

test("Python tracebacks attach the exception line to the frame", () => {
  const found = parseCompilerDiagnostics(
    "Traceback (most recent call last):\n" +
    '  File "/work/main.py", line 3, in <module>\n' +
    "    1/0\n" +
    "ZeroDivisionError: division by zero\n"
  );
  assert.equal(found.length, 1);
  assert.equal(found[0].path, "/work/main.py");
  assert.equal(found[0].line, 3);
  assert.equal(found[0].severity, "error");
  assert.match(found[0].message, /ZeroDivisionError/);
});

test("duplicate compiler lines collapse and empty output parses to nothing", () => {
  const line = "/work/main.c:1:1: error: boom\n";
  assert.equal(parseCompilerDiagnostics(line + line).length, 1);
  assert.deepEqual(parseCompilerDiagnostics(""), []);
  assert.deepEqual(parseCompilerDiagnostics("hello\nworld\n"), []);
});
