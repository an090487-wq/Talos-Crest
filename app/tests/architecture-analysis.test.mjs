import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = resolve(appDir, "src/architecture-analysis.ts");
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
const { analyzeDependencies, classifyArchitecture } = moduleRecord.exports;

const file = (path, content, extension) => ({
  path,
  extension: extension ?? path.split(".").pop(),
  content,
});

test("multi-line import clauses resolve to edges and participate in cycle detection", () => {
  const result = analyzeDependencies("/p", [
    file("/p/src/a.ts", 'import {\n  bValue,\n} from "./b";\nexport const aValue = bValue;\n'),
    file("/p/src/b.ts", 'import { aValue } from "./a";\nexport const bValue = aValue;\n'),
  ], ["/p/src/a.ts", "/p/src/b.ts"]);
  assert.equal(result.edges.length, 2);
  assert.ok(result.edges.every((edge) => edge.circular));
});

test("TypeScript ESM .js specifiers map to .ts sources and @/ aliases resolve from root", () => {
  const result = analyzeDependencies("/p", [
    file("/p/src/main.ts", 'import { x } from "./lib.js";\nimport { y } from "@/lib/util";\nconsole.log(x, y);\n'),
    file("/p/src/lib.ts", "export const x = 1;\n"),
    file("/p/lib/util.ts", "export const y = 2;\n"),
  ], ["/p/src/main.ts", "/p/src/lib.ts", "/p/lib/util.ts"]);
  const targets = result.edges.map((edge) => edge.to).sort();
  assert.deepEqual(targets, ["/p/lib/util.ts", "/p/src/lib.ts"]);
});

test("imports inside comments do not create edges or unresolved entries", () => {
  const result = analyzeDependencies("/p", [
    file("/p/src/a.ts", '// import { gone } from "./gone";\n/* import { also } from "./also"; */\nconst url = "https://example.com"; // not a comment opener in code\nimport { real } from "./real";\nconsole.log(real, url);\n'),
    file("/p/src/real.ts", "export const real = 1;\n"),
  ], ["/p/src/a.ts", "/p/src/real.ts"]);
  assert.equal(result.edges.length, 1);
  assert.equal(result.edges[0].to, "/p/src/real.ts");
  assert.deepEqual(result.unresolved, []);
});

test("python imports resolve regardless of extension casing", () => {
  const result = analyzeDependencies("/p", [
    file("/p/pkg/mod.py", "from . import sibling\n", "PY"),
    file("/p/pkg/sibling.py", "value = 1\n"),
  ], ["/p/pkg/mod.py", "/p/pkg/sibling.py"]);
  assert.equal(result.edges.length, 1);
  assert.equal(result.edges[0].to, "/p/pkg/sibling.py");
});

test("architecture classification splits camelCase filename tokens", () => {
  const components = classifyArchitecture("/p", [
    "/p/src/api/authController.ts",
    "/p/src/database/userRepository.ts",
    "/p/src/components/userCard.tsx",
  ]);
  const byId = Object.fromEntries(components.map((component) => [component.id, component.files]));
  assert.deepEqual(byId.authentication, ["/p/src/api/authController.ts"]);
  assert.deepEqual(byId.database, ["/p/src/database/userRepository.ts"]);
  assert.deepEqual(byId.frontend, ["/p/src/components/userCard.tsx"]);
});
