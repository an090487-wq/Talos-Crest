import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = resolve(appDir, "src/test-discovery.ts");
const compiled = ts.transpileModule(readFileSync(sourcePath, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const moduleRecord = { exports: {} };
new Function("module", "exports", compiled)(moduleRecord, moduleRecord.exports);
const {
  parsePytestCollect,
  parseCargoList,
  parseGoList,
  parseJestList,
  parseTestOutcomes,
} = moduleRecord.exports;

test("pytest collect-only node ids group by file with run specs", () => {
  const files = parsePytestCollect([
    "tests/test_math.py::test_add",
    "tests/test_math.py::TestCalc::test_mul",
    "src/app.py::test_main",
    "==== 3 tests collected in 0.01s ====",
  ].join("\n"));
  assert.equal(files.length, 2);
  assert.equal(files[0].file, "tests/test_math.py");
  assert.equal(files[0].tests.length, 2);
  assert.equal(files[0].tests[1].label, "test_mul");
  assert.deepEqual(files[0].runAll, { program: "python3", args: ["-m", "pytest", "-q", "tests/test_math.py"] });
  assert.deepEqual(files[0].tests[0].run.args, ["-m", "pytest", "-q", "tests/test_math.py::test_add"]);
});

test("cargo --list groups by binary header and skips doc tests", () => {
  const files = parseCargoList([
    "Running unittests src/lib.rs (target/debug/deps/talos_core-abc)",
    "chronicle::tests::creates_store: test",
    "language::tests::validates: test",
    "Running tests/sql.rs (target/debug/deps/sql-def)",
    "schema_reports_foreign_keys: test",
    "Doc-tests talos_core",
    "src/lib.rs - (line 5): compile",
  ].join("\n"));
  assert.equal(files.length, 2);
  assert.equal(files[0].file, "src/lib.rs");
  assert.equal(files[0].tests.length, 2);
  assert.equal(files[0].runAll, null);
  assert.deepEqual(files[1].tests[0].run, { program: "cargo", args: ["test", "--quiet", "schema_reports_foreign_keys"] });
});

test("go -list assigns names to packages from ok lines", () => {
  const files = parseGoList([
    "TestParse",
    "TestFormat",
    "ok  \texample.com/proj/internal/util\t0.002s",
    "TestServe",
    "ok  \texample.com/proj/server\t0.001s",
  ].join("\n"));
  assert.equal(files.length, 2);
  assert.equal(files[0].file, "example.com/proj/internal/util");
  assert.deepEqual(files[0].tests[0].run.args, ["test", "-run", "^TestParse$", "example.com/proj/internal/util"]);
  assert.deepEqual(files[1].runAll, { program: "go", args: ["test", "example.com/proj/server"] });
});

test("jest listTests keeps workspace-relative file paths", () => {
  const files = parseJestList("/ws/src/a.test.ts\n/ws/src/b.spec.tsx\nnoise line\n", "/ws");
  assert.equal(files.length, 2);
  assert.equal(files[0].file, "src/a.test.ts");
  assert.equal(files[0].tests[0].id, "src/a.test.ts");
});

test("outcomes parse failures and passes per ecosystem", () => {
  assert.equal(parseTestOutcomes("pytest", "FAILED tests/t.py::test_a - assert 1 == 2\n").get("tests/t.py::test_a"), "fail");
  const cargo = parseTestOutcomes("cargo", "test foo::bar ... FAILED\ntest foo::baz ... ok\n");
  assert.equal(cargo.get("foo::bar"), "fail");
  assert.equal(cargo.get("foo::baz"), "pass");
  const go = parseTestOutcomes("go", "--- FAIL: TestParse (0.00s)\n--- PASS: TestFormat (0.00s)\n");
  assert.equal(go.get("TestParse"), "fail");
  assert.equal(go.get("TestFormat"), "pass");
  const jest = parseTestOutcomes("jest", "FAIL src/a.test.ts\nPASS src/b.test.ts\n");
  assert.equal(jest.get("src/a.test.ts"), "fail");
  assert.equal(jest.get("src/b.test.ts"), "pass");
});
