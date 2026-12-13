import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test, { beforeEach } from "node:test";
import ts from "typescript";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const errorPath = resolve(appDir, "src/error-chronicle.ts");
const workspacePath = resolve(appDir, "src/workspace-paths.ts");

function loadTs(sourcePath, requireImpl) {
  const compiled = ts.transpileModule(readFileSync(sourcePath, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const moduleRecord = { exports: {} };
  new Function("require", "module", "exports", compiled)(requireImpl, moduleRecord, moduleRecord.exports);
  return moduleRecord.exports;
}

const workspacePaths = loadTs(workspacePath, createRequire(workspacePath));

const calls = [];
let enabled = true;
let nextId = 1;
let clock = 1_000_000;

const invoke = async (command, args) => {
  calls.push({ command, args });
  if (command === "chronicle_status") return { settings: { enabled } };
  if (command === "chronicle_observe") return { id: nextId++ };
  throw new Error(`unexpected command: ${command}`);
};

const { ErrorChronicleBridge, redactChronicleText } = loadTs(errorPath, (specifier) => {
  if (specifier === "@tauri-apps/api/core") return { invoke };
  if (specifier === "./workspace-paths") return workspacePaths;
  throw new Error(`unexpected import: ${specifier}`);
});

function makeBridge(options = {}) {
  return new ErrorChronicleBridge({
    invoke,
    root: () => "/work/project",
    now: () => clock,
    ...options,
  });
}

function observations() {
  return calls
    .filter((call) => call.command === "chronicle_observe")
    .map((call) => call.args.input);
}

function statusChecks() {
  return calls.filter((call) => call.command === "chronicle_status");
}

function diagnostic(overrides = {}) {
  return {
    path: "/work/project/src/api.py",
    source: "custom-rule",
    message: "Missing return statement",
    line: 12,
    column: 3,
    excerpt: "def broken(x):\n  pass\n",
    ...overrides,
  };
}

beforeEach(() => {
  calls.length = 0;
  enabled = true;
  nextId = 1;
  clock = 1_000_000;
});

test("diagnostic errors become bounded, verified observations once per identity", async () => {
  const bridge = makeBridge();
  const input = diagnostic();
  const records = await bridge.recordDiagnostics([input, input]);
  assert.equal(records.length, 1);
  assert.equal(observations().length, 1);
  assert.equal(statusChecks().length, 1);

  const observation = observations()[0];
  assert.equal(observation.kind, "error_memory");
  assert.equal(observation.predicate, "diagnostic_error");
  assert.equal(observation.status, "verified");
  assert.equal(observation.sourcePath, "src/api.py");
  assert.equal(observation.line, 12);
  assert.match(observation.value, /src\/api\.py:12:3/);
  assert.match(observation.evidence, /def broken/);

  await bridge.recordDiagnostics([input]);
  assert.equal(observations().length, 1);
  assert.equal(statusChecks().length, 1);
});

test("a diagnostic recurring after the dedupe TTL is recorded again", async () => {
  const bridge = makeBridge();
  const input = diagnostic();
  await bridge.recordDiagnostics([input]);
  assert.equal(observations().length, 1);
  // Within the TTL the same identity stays deduped...
  clock += 60_000;
  await bridge.recordDiagnostics([input]);
  assert.equal(observations().length, 1);
  // ...but after the 5-minute TTL expires it is recorded afresh.
  clock += 5 * 60 * 1000;
  await bridge.recordDiagnostics([input]);
  assert.equal(observations().length, 2);
});

test("chronicle_status is cached briefly instead of queried per batch", async () => {
  const bridge = makeBridge();
  await bridge.recordDiagnostics([diagnostic({ message: "first problem" })]);
  await bridge.recordDiagnostics([diagnostic({ message: "second problem", line: 20 })]);
  assert.equal(statusChecks().length, 1);
  clock += 16_000;
  await bridge.recordDiagnostics([diagnostic({ message: "third problem", line: 30 })]);
  assert.equal(statusChecks().length, 2);
});

test("disabled Chronicle blocks every error-memory write", async () => {
  enabled = false;
  const bridge = makeBridge();
  const record = await bridge.recordDiagnosticObservation(diagnostic());
  assert.equal(record, null);
  assert.equal(statusChecks().length, 1);
  assert.equal(observations().length, 0);
});

test("error text removes secrets and neutralises benign marker words", () => {
  const result = redactChronicleText(
    "Unexpected token password=hunter2 api_key: abcdef123456 sk-abcdefghijklmnop Bearer qrstuvwxyz123456",
    500
  );
  assert.match(result, /Unexpected symbol/);
  assert.ok(!result.includes("hunter2"));
  assert.ok(!result.includes("abcdef123456"));
  assert.ok(!result.includes("sk-abcdefghijklmnop"));
  assert.ok(!result.includes("qrstuvwxyz123456"));
  assert.ok(!result.includes("token"));
  assert.match(result, /\[redacted\]/);
});

test("run failures keep bounded stderr and never record twice for one run", async () => {
  const bridge = makeBridge();
  bridge.beginRun("run-1", "python", "/work/project/main.py");
  bridge.captureRunOutput("run-1", "stdout", "hello\n".repeat(1_000));
  bridge.captureRunOutput(
    "run-1",
    "stderr",
    `Traceback (most recent call last):\nZeroDivisionError: division by zero\n${"x".repeat(5_000)}`
  );
  const record = await bridge.finishRun("run-1", 1);
  assert.ok(record);
  assert.equal(observations().length, 1);

  const observation = observations()[0];
  assert.equal(observation.predicate, "run_error");
  assert.equal(observation.status, "verified");
  assert.equal(observation.sourcePath, "main.py");
  assert.match(observation.value, /exit 1/);
  assert.match(observation.evidence, /ZeroDivisionError/);
  assert.ok(Array.from(observation.evidence).length <= 1_600);

  await bridge.finishRun("run-1", 1);
  assert.equal(observations().length, 1);
});

test("build failures are recorded as verified build errors with bounded evidence", async () => {
  const bridge = makeBridge();
  const record = await bridge.recordBuildFailure({
    language: "C",
    path: "/work/project/main.c",
    exitCode: 1,
    stderr: `main.c:1:1: error: boom\n${"x".repeat(5_000)}`,
    stdout: "",
  });
  assert.ok(record);
  assert.equal(observations().length, 1);
  const observation = observations()[0];
  assert.equal(observation.predicate, "build_error");
  assert.equal(observation.sourceKind, "build");
  assert.equal(observation.status, "verified");
  assert.equal(observation.sourcePath, "main.c");
  assert.match(observation.value, /Build failed \(C, exit 1\)/);
  assert.match(observation.evidence, /error: boom/);
  assert.ok(Array.from(observation.evidence).length <= 1_600);
});

test("verified changes are recorded with bounded, redacted evidence", async () => {
  const bridge = makeBridge();
  const record = await bridge.recordChangeVerification({
    path: "/work/project/src/api.py",
    summary: "fixed 1 · introduced 1",
    evidence: "+ [error] line 9: token=supersecretvalue leaked\n- [error] line 2: old problem",
    fixedCount: 1,
    introducedCount: 1,
  });
  assert.ok(record);
  assert.equal(observations().length, 1);
  const observation = observations()[0];
  assert.equal(observation.predicate, "verified_change");
  assert.equal(observation.sourceKind, "change");
  assert.equal(observation.sourcePath, "src/api.py");
  assert.match(observation.value, /Verified change in src\/api\.py: fixed 1 · introduced 1/);
  assert.doesNotMatch(observation.evidence, /supersecretvalue/);
});

test("a change after an error writes an inferred, non-causal link once", async () => {
  const bridge = makeBridge();
  await bridge.recordDiagnosticObservation(diagnostic({
    message: "NameError: missing name",
    path: "/work/project/src/api.py",
  }));

  const links = await bridge.linkPendingErrorsToChangedPaths(
    "/work/project",
    ["/work/project/src/api.py"]
  );
  assert.equal(links.length, 1);
  const link = observations()[1];
  assert.equal(link.kind, "error_change_link");
  assert.equal(link.predicate, "error_preceded_change");
  assert.equal(link.status, "inferred");
  assert.equal(link.sourcePath, "src/api.py");
  assert.match(link.value, /Possible link/);
  assert.ok(!/caused|proven/i.test(link.value));

  await bridge.linkPendingErrorsToChangedPaths("/work/project", ["src/api.py"]);
  assert.equal(observations().length, 2);
});

test("run failures link through workspace-relative changed paths", async () => {
  const bridge = makeBridge();
  await bridge.recordRunFailure({
    runId: "run-2",
    language: "python",
    path: "/work/project/main.py",
    exitCode: 2,
    stderr: "SyntaxError: invalid syntax\n",
  });
  const links = await bridge.linkPendingErrorsToChangedPaths(
    "/work/project",
    ["src/../main.py"]
  );
  assert.equal(links.length, 1);
  assert.equal(observations()[1].predicate, "error_preceded_change");
  assert.equal(observations()[1].sourcePath, "main.py");
});

test("pending errors never link across workspaces", async () => {
  let root = "/work/project";
  const bridge = makeBridge({ root: () => root });
  await bridge.recordDiagnosticObservation(diagnostic());
  root = "/work/other";
  const links = await bridge.linkPendingErrorsToChangedPaths(
    "/work/other",
    ["/work/other/src/api.py"]
  );
  assert.equal(links.length, 0);
  assert.equal(observations().length, 1);
});

test("main wires diagnostics, run events, and workspace changes into error memory", () => {
  const main = readFileSync(resolve(appDir, "src/main.ts"), "utf8");
  for (const fragment of [
    "new ErrorChronicleBridge",
    "errorChronicle.recordDiagnostics",
    "errorChronicle.beginRun",
    "errorChronicle.captureRunOutput",
    "errorChronicle.failRun",
    "errorChronicle.finishRun",
    "errorChronicle.recordBuildFailure",
    'invoke("run_stop"',
    "errorChronicle.linkPendingErrorsToChangedPaths",
    'document.addEventListener("talos:workspace-files-changed"',
  ]) {
    assert.ok(main.includes(fragment), `main.ts is missing ${fragment}`);
  }
});
