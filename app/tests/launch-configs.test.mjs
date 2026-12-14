import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = resolve(appDir, "src/launch-configs.ts");
const compiled = ts.transpileModule(readFileSync(sourcePath, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const moduleRecord = { exports: {} };
new Function("module", "exports", compiled)(moduleRecord, moduleRecord.exports);
const { parseLaunchEnv, formatLaunchEnv, validateLaunchConfigName, resolveLaunchCwd, sanitizeLaunchConfigs } =
  moduleRecord.exports;

test("env text parses KEY=VALUE, skips comments, reports invalid lines", () => {
  const { env, invalid } = parseLaunchEnv("# comment\nPORT=8080\nEMPTY=\n\nBAD LINE\n1BAD=x\nGREETING=hello world\n");
  assert.deepEqual(env, { PORT: "8080", EMPTY: "", GREETING: "hello world" });
  assert.deepEqual(invalid, ["BAD LINE", "1BAD=x"]);
});

test("env format round-trips sorted", () => {
  const env = { ZED: "1", ALPHA: "2" };
  assert.equal(formatLaunchEnv(env), "ALPHA=2\nZED=1");
  assert.deepEqual(parseLaunchEnv(formatLaunchEnv(env)).env, env);
});

test("name validation rejects empty and duplicates case-insensitively", () => {
  const existing = [{ id: "1", name: "Dev", args: "", env: {}, cwd: "" }];
  assert.ok(validateLaunchConfigName("  ", existing));
  assert.ok(validateLaunchConfigName("dev", existing));
  assert.equal(validateLaunchConfigName("dev", existing, "1"), null);
  assert.equal(validateLaunchConfigName("Prod", existing), null);
});

test("cwd resolution joins relative paths to the workspace only", () => {
  assert.equal(resolveLaunchCwd("/ws", ""), null);
  assert.equal(resolveLaunchCwd("/ws", "sub/dir"), "/ws/sub/dir");
  assert.equal(resolveLaunchCwd(null, "sub"), null);
  assert.equal(resolveLaunchCwd("/ws", "/abs/path"), "/abs/path");
  assert.equal(resolveLaunchCwd("/ws", "C:\\work"), "C:\\work");
});

test("sanitize drops malformed persisted entries and bad env keys", () => {
  const configs = sanitizeLaunchConfigs([
    { id: "a", name: "Dev", args: "--x", env: { GOOD: "1", "9BAD": "2", NOPE: 3 }, cwd: "sub" },
    { name: "no id" },
    "garbage",
  ]);
  assert.equal(configs.length, 1);
  assert.deepEqual(configs[0].env, { GOOD: "1" });
  assert.equal(configs[0].cwd, "sub");
});
