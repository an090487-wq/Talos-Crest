import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = resolve(appDir, "src/sql-workbench.ts");
const source = await readFile(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const moduleRecord = { exports: {} };
const stubs = {
  "@tauri-apps/api/core": { invoke: async () => { throw new Error("stubbed"); } },
  "@tauri-apps/plugin-dialog": { open: async () => null, save: async () => null },
  "./ui/dialogs": { openModalDialog: () => null },
  "./platform": { writeBytes: async () => undefined },
  "./window-state": { getWindowValue: () => null, setWindowValue: () => undefined },
};
new Function("require", "module", "exports", compiled)(
  (specifier) => {
    if (specifier in stubs) return stubs[specifier];
    throw new Error(`unexpected import: ${specifier}`);
  },
  moduleRecord,
  moduleRecord.exports
);
const { formatSqlValue, parseCellValue, filterSqlRows, sortSqlRows, sqlRowsToCsv, sqlRowsToJson } = moduleRecord.exports;

test("cell formatting covers null, numbers, text, and blobs", () => {
  assert.equal(formatSqlValue(null), "");
  assert.equal(formatSqlValue(42), "42");
  assert.equal(formatSqlValue(91.5), "91.5");
  assert.equal(formatSqlValue("Asha"), "Asha");
  assert.equal(formatSqlValue({ $blob: 2048, hex: "deadbeef" }), "‹blob 2048 bytes›");
});

test("cell parsing treats the NULL literal as SQL NULL and keeps other text verbatim", () => {
  assert.equal(parseCellValue("NULL"), null);
  assert.equal(parseCellValue(" null "), null);
  assert.equal(parseCellValue("nullable"), "nullable");
  assert.equal(parseCellValue(""), "");
  assert.equal(parseCellValue("  padded text  "), "  padded text  ");
});

test("workbench is wired into the rail, palette, and Rust sql commands", async () => {
  const html = await readFile(resolve(appDir, "index.html"), "utf8");
  const main = await readFile(resolve(appDir, "src/main.ts"), "utf8");
  const rust = await readFile(resolve(appDir, "src-tauri/src/lib.rs"), "utf8");
  assert.match(html, /id="sql-workbench"/);
  assert.match(html, /id="sql-editor"/);
  assert.match(html, /id="sql-grid-wrap"/);
  assert.match(html, /data-view="database"/);
  assert.match(main, /case "database":\s*\n\s*openSqlWorkbench\(\);/);
  assert.match(main, /initSqlWorkbench\(\);/);
  for (const command of ["sql_open", "sql_create", "sql_query", "sql_update_cell", "sql_insert_row", "sql_delete_row"]) {
    assert.match(source, new RegExp(`invoke[^"]*"${command}"|invoke<[^>]+>\\("${command}"`), `${command} called from the workbench`);
    assert.match(rust, new RegExp(`sqlwork::${command}`), `${command} registered in Rust`);
  }
});

test("grid rows filter and sort client-side", () => {
  const rows = [["Asha", 91.5], ["Ravi", 72], ["Meera", null]];
  assert.deepEqual(filterSqlRows(rows, "rav"), [["Ravi", 72]]);
  assert.equal(filterSqlRows(rows, "").length, 3);
  assert.deepEqual(sortSqlRows(rows, 1, 1).map((r) => r[0]), ["Ravi", "Asha", "Meera"]);
  assert.deepEqual(sortSqlRows(rows, 1, -1).map((r) => r[0]), ["Asha", "Ravi", "Meera"]);
  assert.deepEqual(sortSqlRows(rows, 0, 1).map((r) => r[0]), ["Asha", "Meera", "Ravi"]);
});

test("grid exports escape CSV and shape JSON rows", () => {
  const csv = sqlRowsToCsv(["name", "note"], [["Asha", 'said "hi", then left'], ["Ravi", null]]);
  assert.equal(csv, 'name,note\nAsha,"said ""hi"", then left"\nRavi,');
  const json = JSON.parse(sqlRowsToJson(["id", "name"], [[1, "Asha"]]));
  assert.deepEqual(json, [{ id: 1, name: "Asha" }]);
});
