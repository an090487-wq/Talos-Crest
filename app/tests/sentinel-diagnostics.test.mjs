import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";
import { EditorState } from "@codemirror/state";
import { languages } from "@codemirror/language-data";
import { LanguageDescription, ensureSyntaxTree } from "@codemirror/language";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function loadTs(relativePath, requireMap = {}) {
  const sourcePath = resolve(appDir, relativePath);
  const compiled = ts.transpileModule(readFileSync(sourcePath, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const module = { exports: {} };
  const nodeRequire = createRequire(sourcePath);
  new Function("require", "module", "exports", compiled)(
    (id) => requireMap[id] ?? nodeRequire(id),
    module,
    module.exports
  );
  return module.exports;
}

const mask = loadTs("src/sentinel/rules/mask.ts");
const secrets = loadTs("src/sentinel/rules/secrets.ts", { "./mask": mask });
const code = loadTs("src/sentinel/rules/code.ts", { "./mask": mask });
const config = loadTs("src/sentinel/rules/config.ts", { "./mask": mask });
const { sentinelDiagnosticsForState } = loadTs("src/sentinel/diagnostics.ts", {
  "./rules/code": code,
  "./rules/config": config,
  "./rules/secrets": secrets,
});

async function makeState(doc, filename = "main.js") {
  const desc = LanguageDescription.matchFilename(languages, filename);
  const support = desc ? await desc.load() : [];
  const state = EditorState.create({ doc, extensions: support ? [support] : [] });
  ensureSyntaxTree(state, state.doc.length, 200);
  return state;
}

test("secrets inside strings are found, secrets in comments are not, eval in strings is ignored", async () => {
  const state = await makeState([
    'const key = "AKIA1234567890ABCDEF";',
    "// AKIA1234567890ABCDEF only in a comment",
    "eval(userInput);",
    'const label = "eval(notCode)";',
  ].join("\n"));
  const diagnostics = sentinelDiagnosticsForState(state, "/work/main.js");
  const secretHits = diagnostics.filter((d) => /AWS access key/.test(d.message));
  assert.equal(secretHits.length, 1);
  const evalHits = diagnostics.filter((d) => /eval|code execution|command execution/i.test(d.message));
  assert.equal(evalHits.length, 1);
});

test("results are cached for identical document text", async () => {
  const state = await makeState('const key = "AKIA1234567890ABCDEF";\n');
  const first = sentinelDiagnosticsForState(state, "/work/main.js");
  const second = sentinelDiagnosticsForState(state, "/work/main.js");
  assert.strictEqual(first, second);
  assert.equal(first.length, 1);
});

test("oversized documents skip editor sentinel scans instead of lagging", async () => {
  const big = ("const x = 1;\n".repeat(30_000)) + 'const key = "AKIA1234567890ABCDEF";\n';
  const state = await makeState(big);
  assert.deepEqual(sentinelDiagnosticsForState(state, "/work/main.js"), []);
});
