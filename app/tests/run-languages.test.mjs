import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(appDir, "index.html"), "utf8");
const main = readFileSync(resolve(appDir, "src/main.ts"), "utf8");
const languagesDir = resolve(appDir, "../languages");

const configs = Object.fromEntries(
  readdirSync(languagesDir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => [
      name.replace(/\.json$/, ""),
      JSON.parse(readFileSync(resolve(languagesDir, name), "utf8")),
    ])
);

const expected = {
  c: { extensions: [".c"], run: "gcc" },
  cpp: { extensions: [".cpp", ".cc", ".cxx"], run: "g++" },
  rust: { extensions: [".rs"], run: "rustc" },
  go: { extensions: [".go"], run: "go run" },
  java: { extensions: [".java"], run: "java " },
  python: { extensions: [".py"], run: "python3" },
  javascript: { extensions: [".js", ".mjs"], run: "node" },
  bash: { extensions: [".sh", ".bash"], run: "bash" },
  php: { extensions: [".php"], run: "php" },
  ruby: { extensions: [".rb"], run: "ruby" },
};

test("bundled desktop run languages cover every advertised tool", () => {
  for (const [id, details] of Object.entries(expected)) {
    const config = configs[id];
    assert.ok(config, `missing ${id}.json`);
    assert.equal(config.id, id);
    assert.deepEqual(config.extensions, details.extensions);
    assert.ok(config.run?.includes(details.run), `${id} has the wrong run command`);
  }
});

test("compiled languages write to a temporary output instead of the source folder", () => {
  for (const id of ["c", "cpp", "rust"]) {
    assert.match(configs[id].run, /\{output\}/);
  }
});

test("run dropdown exposes every built-in language", () => {
  for (const id of Object.keys(expected)) {
    assert.match(html, new RegExp(`<option value="${id}">`));
  }
});

test("extension inference and guidance cover desktop run languages", () => {
  for (const fragment of [
    'extension === "rs" ? "rust"',
    'extension === "go" ? "go"',
    'extension === "java" ? "java"',
    'extension === "sh" || extension === "bash" ? "bash"',
    'extension === "php" ? "php"',
    'extension === "rb" ? "ruby"',
  ]) {
    assert.ok(main.includes(fragment), `missing inference: ${fragment}`);
  }
  assert.match(main, /Open a \.py, \.js, \.c, \.cpp, \.rs, \.go, \.java, \.sh, \.php, or \.rb file/);
});

test("Android runner keeps its smaller Termux allow-list", () => {
  assert.match(main, /const androidLanguages = new Set\(\["python", "javascript", "c", "cpp", "java"\]\)/);
});
