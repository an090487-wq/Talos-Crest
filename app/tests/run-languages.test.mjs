import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(appDir, "index.html"), "utf8");
const main = readFileSync(resolve(appDir, "src/main.ts"), "utf8");
const rust = readFileSync(resolve(appDir, "src-tauri/src/lib.rs"), "utf8");
const languagesDir = resolve(appDir, "../languages");

const configs = Object.fromEntries(
  readdirSync(languagesDir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => [
      name.replace(/\.json$/, ""),
      JSON.parse(readFileSync(resolve(languagesDir, name), "utf8")),
    ])
);

const required = [
  "c", "cpp", "rust", "go", "java", "python", "javascript", "typescript", "bash",
  "php", "ruby", "r", "sql", "perl", "lua", "kotlin", "scala", "swift", "dart",
  "julia", "haskell", "ocaml", "elixir", "erlang", "clojure", "groovy", "crystal",
  "nim", "zig", "d", "fortran", "pascal", "tcl", "racket", "scheme", "verilog",
  "vhdl", "octave", "assembly", "cobol", "prolog", "solidity", "webassembly",
  "csharp", "fsharp", "powershell", "zsh", "fish", "awk", "raku", "commonlisp",
  "coffeescript", "nushell", "vala", "odin", "hare",
];

const buildable = [
  "c", "cpp", "rust", "go", "java", "typescript", "kotlin", "scala", "swift", "dart",
  "haskell", "groovy", "crystal", "nim", "zig", "d", "fortran", "pascal", "assembly",
  "cobol", "webassembly", "csharp", "vala", "odin", "hare", "solidity", "vhdl",
];

const interpreted = [
  "python", "javascript", "bash", "php", "ruby", "r", "sql", "perl", "lua", "julia",
  "ocaml", "elixir", "erlang", "clojure", "tcl", "racket", "scheme", "octave",
  "prolog", "fsharp", "powershell", "zsh", "fish", "awk", "raku", "commonlisp",
  "coffeescript", "nushell",
];

test("bundled run catalogue reaches the 50-70 language target", () => {
  assert.ok(Object.keys(configs).length >= 50, "at least 50 language configs");
  assert.ok(Object.keys(configs).length <= 100, "catalogue stays reviewable");
  for (const id of required) {
    assert.ok(configs[id], `missing ${id}.json`);
  }
});

test("every language config is safe to load and run", () => {
  const ids = new Set();
  const extensions = new Map();
  for (const [fileId, config] of Object.entries(configs)) {
    assert.equal(config.id, fileId, `${fileId}.json id must match its filename`);
    assert.match(config.id, /^[a-z0-9][a-z0-9_-]{0,63}$/, `${fileId} id`);
    assert.ok(config.name?.trim(), `${fileId} name`);
    assert.ok(Array.isArray(config.extensions) && config.extensions.length > 0, `${fileId} extensions`);
    assert.ok(config.run, `${fileId} must expose a run command`);
    assert.ok(config.run.includes("{file}"), `${fileId} run command must use {file}`);
    assert.ok(!/[\0\r\n]/.test(config.run), `${fileId} run command must be one line`);
    if (config.build != null) {
      assert.ok(config.build.includes("{file}"), `${fileId} build command must use {file}`);
      assert.ok(!/[\0\r\n]/.test(config.build), `${fileId} build command must be one line`);
    }
    assert.ok(!ids.has(config.id), `duplicate id ${config.id}`);
    ids.add(config.id);
    for (const extension of config.extensions) {
      assert.match(extension, /^\.[A-Za-z0-9_+-]+$/, `${fileId} extension`);
      const key = extension.toLowerCase();
      assert.ok(!extensions.has(key), `duplicate extension ${extension} for ${fileId} and ${extensions.get(key)}`);
      extensions.set(key, fileId);
    }
  }
});

test("compiled languages use private temporary outputs", () => {
  for (const id of buildable) {
    assert.ok(configs[id]?.build, `${id} must expose a build command`);
  }
  for (const id of buildable) {
    if (id === "typescript" || id === "solidity") continue;
    assert.match(configs[id].build, /\{output\}/, `${id} build must write to {output}`);
  }
  for (const id of ["c", "cpp", "rust"]) {
    assert.match(configs[id].run, /\{output\}/, `${id} run must execute a temporary binary`);
  }
  for (const id of interpreted) {
    assert.equal(configs[id].build, null, `${id} is interpreted and must not claim a build step`);
  }
});

test("templates that need suffixes or compiler fallbacks encode them", () => {
  // kotlinc only writes a runnable jar when the destination ends in .jar;
  // the temporary output path has no extension by design.
  assert.match(configs.kotlin.run, /\{output\}\.jar/);
  assert.match(configs.kotlin.build, /\{output\}\.jar/);
  // Mono ships mcs where csc is absent; builds must not assume csc.
  assert.match(configs.csharp.run, /command -v csc/);
  assert.match(configs.csharp.run, /\bmcs\b/);
  // Assembly builds must link, not stop at the object file.
  assert.match(configs.assembly.build, /ld \{output\}\.o -o \{output\}/);
});

test("running HTML opens Live Studio without the Output panel", () => {
  const branch = main.match(/if \(extension === "html" \|\| extension === "htm"\) \{([\s\S]*?)\n  \}/);
  assert.ok(branch, "HTML run branch exists");
  assert.match(branch[1], /showPanel\(false\)/);
  assert.match(branch[1], /previewHtml\(\)/);
  assert.doesNotMatch(branch[1], /showPanel\(true\)/);
  assert.doesNotMatch(branch[1], /showTab\("output"\)/);
});

test("the Build tab is wired to the build commands", () => {
  assert.match(html, /id="btn-build"/);
  assert.match(html, /id="btn-build-run"/);
  assert.match(html, /id="build-output"/);
  assert.match(main, /async function buildFile\(\)/);
  assert.match(main, /invoke<RunResult>\("build_file"/);
  assert.match(main, /invoke<RunResult>\("build_source"/);
  assert.match(rust, /fn build_file\(/);
  assert.match(rust, /fn build_source\(/);
  assert.match(rust, /fn build_language\(/);
});

test("the run dropdown exposes every bundled language", () => {
  for (const id of Object.keys(configs)) {
    assert.match(html, new RegExp(`<option value="${id}">`), `missing dropdown option ${id}`);
  }
});

test("extension inference covers every bundled language", () => {
  assert.match(main, /const RUN_LANGUAGE_BY_EXTENSION: Record<string, string>/);
  for (const [id, config] of Object.entries(configs)) {
    for (const extension of config.extensions) {
      const key = extension.slice(1);
      assert.match(
        main,
        new RegExp(`\\b${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}: "${id}"`),
        `${id} is missing inference for ${extension}`
      );
    }
  }
});

test("language detection knows fenced names for the new languages", () => {
  const detect = readFileSync(resolve(appDir, "src/language-detect.ts"), "utf8");
  for (const tag of ["kotlin", "scala", "swift", "dart", "julia", "haskell", "ocaml", "elixir", "erlang", "clojure", "groovy", "crystal", "nim", "zig", "fortran", "pascal", "tcl", "racket", "scheme", "verilog", "vhdl", "octave", "asm", "nasm", "cobol", "prolog", "solidity", "wat", "webassembly", "csharp", "fsharp", "powershell", "raku", "commonlisp", "coffeescript", "nushell", "vala", "odin", "hare"]) {
    assert.match(detect, new RegExp(`\\b${tag}:`), `missing fenced alias ${tag}`);
  }
});

test("runs are stoppable, bounded, and re-runnable without orphaning processes", () => {
  assert.match(rust, /fn run_stop\(id: String\)/);
  assert.match(rust, /run_stop,/);
  assert.match(rust, /fn run_captured_bounded\(/);
  assert.match(rust, /Duration::from_secs\(120\)/);
  assert.match(rust, /Duration::from_secs\(300\)/);
  assert.match(rust, /MAX_CAPTURED_STREAM_BYTES/);
  assert.match(rust, /kill_process_group/);
  // Frontend: pressing Run again stops the previous interactive process, and
  // both Output and Build panels cap their DOM nodes.
  assert.match(main, /invoke\("run_stop", \{ id: previousRunId \}\)/);
  assert.match(main, /const MAX_OUTPUT_NODES = 1000;/);
  assert.match(main, /while \(el\.childElementCount > MAX_OUTPUT_NODES\)/);
});

test("LSP configs are optional single binaries that can never break a build", () => {
  for (const [id, config] of Object.entries(configs)) {
    if (!config.lsp) continue;
    // One executable token, no shell syntax: a plugin-supplied server command
    // is spawned directly (never through a shell), and a missing server is
    // reported as unavailable with local checks still active.
    assert.match(config.lsp.command, /^[A-Za-z0-9][A-Za-z0-9._-]*$/, `${id} LSP command must be a single binary name`);
    assert.ok(Array.isArray(config.lsp.args), `${id} LSP args`);
    for (const arg of config.lsp.args) {
      assert.match(arg, /^[A-Za-z0-9._-]+$/s, `${id} LSP arg must be a plain token: ${arg}`);
    }
  }
  // Building and running must not depend on highlighting or language servers:
  // the build path renders only the configured run/build template.
  const buildFn = rust.slice(rust.indexOf("fn build_language"), rust.indexOf("fn valid_run_id"));
  assert.ok(buildFn.length > 0, "build_language exists");
  assert.doesNotMatch(buildFn, /\blsp\b/i);
  assert.doesNotMatch(buildFn, /desc\.load|highlight/i);
});

test("a failed lazy language parser degrades to plain text instead of rejecting file opens", () => {
  const fn = main.slice(main.indexOf("async function applyLanguageDescription"), main.indexOf("function findLanguageDescription"));
  assert.ok(fn.length > 0, "applyLanguageDescription exists");
  assert.match(fn, /try \{\s*support = await desc\.load\(\);/);
  assert.match(fn, /catch \(error\) \{/);
  assert.match(fn, /effectiveDesc = null/);
  assert.match(fn, /as plain text/);
});

test("Android runner keeps its smaller Termux allow-list", () => {
  assert.match(main, /const androidLanguages = new Set\(\["python", "javascript", "c", "cpp", "java"\]\)/);
});
