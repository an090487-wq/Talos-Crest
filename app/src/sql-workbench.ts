// Talos SQL Workbench: browse a SQLite database's schema, run queries, and
// edit table data in a spreadsheet grid that writes back cell by cell.
// All database work happens in the Rust sqlwork commands (bundled SQLite).

import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { writeBytes } from "./platform";
import { getWindowValue, setWindowValue } from "./window-state";
import { openModalDialog } from "./ui/dialogs";

type SqlValue = string | number | boolean | null | { $blob: number; hex: string };

interface SqlColumn {
  name: string;
  declType: string;
  notNull: boolean;
  pk: boolean;
}

interface SqlForeignKey {
  column: string;
  referencesTable: string;
  referencesColumn: string;
}

interface SqlTable {
  name: string;
  kind: string;
  columns: SqlColumn[];
  rowCount: number;
  foreignKeys?: SqlForeignKey[];
}

interface SqlSchema {
  tables: SqlTable[];
}

interface SqlQueryResult {
  columns: string[];
  rows: SqlValue[][];
  affected: number;
  truncated: boolean;
}

const $ = (id: string) => document.getElementById(id)!;
const sql = (id: string) => $(id) as HTMLElement;

let dbPath: string | null = null;
let schema: SqlSchema | null = null;
let browseTable: SqlTable | null = null;
let browsePkColumn: string | null = null;
let browsePkIndex = -1;
let initialized = false;
let gridResult: SqlQueryResult | null = null;
let gridSort: { column: number; dir: 1 | -1 } | null = null;
let gridFilter = "";
let chartOn = false;

export function filterSqlRows(rows: SqlValue[][], text: string): SqlValue[][] {
  const query = text.trim().toLowerCase();
  if (!query) return rows;
  return rows.filter((row) => row.some((value) => formatSqlValue(value).toLowerCase().includes(query)));
}

export function sortSqlRows(rows: SqlValue[][], columnIndex: number, dir: 1 | -1): SqlValue[][] {
  return [...rows].sort((left, right) => {
    const x = left[columnIndex] ?? null;
    const y = right[columnIndex] ?? null;
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    const cmp = typeof x === "number" && typeof y === "number"
      ? x - y
      : formatSqlValue(x).localeCompare(formatSqlValue(y));
    return cmp * dir;
  });
}

function visibleRows(result: SqlQueryResult): SqlValue[][] {
  let rows = filterSqlRows(result.rows, gridFilter);
  if (gridSort) rows = sortSqlRows(rows, gridSort.column, gridSort.dir);
  return rows;
}

export function sqlRowsToCsv(columns: string[], rows: SqlValue[][]): string {
  const escapeCell = (value: SqlValue) => {
    const text = formatSqlValue(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [columns.join(","), ...rows.map((row) => row.map(escapeCell).join(","))].join("\n");
}

export function sqlRowsToJson(columns: string[], rows: SqlValue[][]): string {
  return JSON.stringify(
    rows.map((row) => Object.fromEntries(columns.map((column, index) => [column, row[index] ?? null]))),
    null,
    2,
  );
}

const HISTORY_KEY = "talos.sql-history";

function loadSqlHistory(): string[] {
  try {
    const parsed: unknown = JSON.parse(getWindowValue(HISTORY_KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string").slice(0, 30)
      : [];
  } catch {
    return [];
  }
}

function recordSqlHistory(query: string): void {
  const trimmed = query.trim();
  if (!trimmed) return;
  const next = [trimmed, ...loadSqlHistory().filter((item) => item !== trimmed)].slice(0, 30);
  setWindowValue(HISTORY_KEY, JSON.stringify(next));
  renderSqlHistory();
}

function renderSqlHistory(): void {
  const list = $("sql-history");
  if (!list) return;
  list.textContent = "";
  const items = loadSqlHistory();
  if (!items.length) {
    list.appendChild(el("div", "sql-empty", "Queries you run will appear here."));
    return;
  }
  for (const item of items) {
    const button = el("button", "sql-history-item", item);
    button.type = "button";
    button.title = item;
    button.addEventListener("click", () => {
      const editor = sql("sql-editor") as HTMLTextAreaElement;
      editor.value = item;
      editor.focus();
    });
    list.appendChild(button);
  }
}

export function formatSqlValue(value: SqlValue): string {
  if (value === null) return "";
  if (typeof value === "object") return `‹blob ${value.$blob} bytes›`;
  return String(value);
}

/** Cell text to a bindable JSON value. The literal NULL writes SQL NULL. */
export function parseCellValue(text: string): string | null {
  return text.trim().toUpperCase() === "NULL" ? null : text;
}

function setStatus(message: string, isError = false) {
  const status = $("sql-status");
  status.textContent = message;
  status.classList.toggle("err", isError);
  status.title = message;
}

function setBusy(busy: boolean) {
  ($("sql-run") as HTMLButtonElement).disabled = busy;
  ($("sql-refresh") as HTMLButtonElement).disabled = busy;
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function renderSchema() {
  const list = $("sql-tables");
  list.textContent = "";
  if (!dbPath) {
    list.appendChild(el("div", "sql-empty", "Open or create a SQLite database to see its tables."));
    return;
  }
  if (!schema || !schema.tables.length) {
    list.appendChild(el("div", "sql-empty", "No tables or views yet. Create one from the query editor, e.g. CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT);"));
    return;
  }
  for (const table of schema.tables) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `sql-table sql-table--${table.kind}${browseTable?.name === table.name ? " active" : ""}`;
    const title = document.createElement("span");
    title.className = "sql-table-name";
    title.textContent = table.name;
    const meta = document.createElement("span");
    meta.className = "sql-table-meta";
    const fks = table.foreignKeys ?? [];
    meta.textContent = table.kind === "view" ? "view" : `${table.rowCount} rows${fks.length ? ` · ${fks.length} FK` : ""}`;
    if (fks.length) {
      button.title = fks
        .map((fk) => `${fk.column} → ${fk.referencesTable}.${fk.referencesColumn || "(primary key)"}`)
        .join("\n");
    }
    button.append(title, meta);
    button.addEventListener("click", () => void browse(table));
    list.appendChild(button);
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function pkFor(table: SqlTable): { column: string; index: number } | null {
  const pkColumns = table.columns.filter((column) => column.pk);
  if (pkColumns.length === 1) {
    return { column: pkColumns[0].name, index: table.columns.findIndex((c) => c.pk) };
  }
  return null;
}

async function browse(table: SqlTable) {
  if (!dbPath) return;
  browseTable = table;
  resetGridViewState();
  renderSchema();
  setBusy(true);
  try {
    const pk = pkFor(table);
    let query: string;
    let result: SqlQueryResult;
    let editable: { column: string; index: number } | null = pk;
    if (pk) {
      query = `SELECT * FROM ${quoteIdent(table.name)} LIMIT 1000`;
      result = await invoke<SqlQueryResult>("sql_query", { path: dbPath, sql: query });
    } else {
      // No single-column PK: key rows by rowid when the table has one.
      try {
        query = `SELECT rowid AS __rowid, * FROM ${quoteIdent(table.name)} LIMIT 1000`;
        result = await invoke<SqlQueryResult>("sql_query", { path: dbPath, sql: query });
        editable = { column: "__rowid", index: 0 };
      } catch {
        query = `SELECT * FROM ${quoteIdent(table.name)} LIMIT 1000`;
        result = await invoke<SqlQueryResult>("sql_query", { path: dbPath, sql: query });
        editable = null;
      }
    }
    browsePkColumn = editable?.column ?? null;
    browsePkIndex = editable?.index ?? -1;
    (sql("sql-editor") as HTMLTextAreaElement).value = query;
    renderGrid(result, editable !== null);
    setStatus(editable
      ? `${table.name}: ${result.rows.length} rows shown — cells are editable (type NULL for SQL NULL).`
      : `${table.name}: ${result.rows.length} rows shown (read-only: no single-column key).`);
  } catch (error) {
    setStatus(String(error), true);
  } finally {
    setBusy(false);
  }
}

function renderChart(result: SqlQueryResult): HTMLElement {
  const wrap = el("div", "sql-chart");
  const rows = visibleRows(result);
  const columnIndex = result.columns.findIndex((_, index) =>
    rows.some((row) => typeof row[index] === "number"));
  if (columnIndex < 0) {
    wrap.appendChild(el("div", "sql-empty", "Chart needs a numeric column."));
    return wrap;
  }
  const values = rows
    .map((row) => ({
      label: formatSqlValue(row[0]),
      value: typeof row[columnIndex] === "number" ? (row[columnIndex] as number) : 0,
    }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
    .slice(0, 20);
  const max = Math.max(1, ...values.map((entry) => Math.abs(entry.value)));
  wrap.appendChild(el("div", "sql-chart-title", `${result.columns[columnIndex]} (top ${values.length})`));
  for (const entry of values) {
    const rowEl = el("div", "sql-chart-bar-row");
    const label = el("span", "sql-chart-label", entry.label);
    label.title = entry.label;
    const track = el("div", "sql-chart-track");
    const bar = el("div", "sql-chart-bar");
    bar.style.width = `${Math.max(2, (Math.abs(entry.value) / max) * 100)}%`;
    track.appendChild(bar);
    const valueEl = el("span", "sql-chart-value", String(entry.value));
    rowEl.append(label, track, valueEl);
    wrap.appendChild(rowEl);
  }
  return wrap;
}

function renderGrid(result: SqlQueryResult, editable: boolean) {
  gridResult = result;
  const wrap = $("sql-grid-wrap");
  wrap.textContent = "";
  $("sql-row-actions").classList.toggle("hidden", !(editable && browseTable));
  if (!result.columns.length) {
    wrap.appendChild(el("div", "sql-empty", "Statement executed. Use Refresh to reload the schema."));
    return;
  }
  const table = document.createElement("table");
  table.className = "sql-grid";
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  if (editable) headRow.appendChild(el("th", "sql-grid-rowhead", ""));
  result.columns.forEach((column, columnIndex) => {
    const sorted = gridSort?.column === columnIndex;
    const th = el(
      "th",
      sorted ? "sql-sortable sorted" : "sql-sortable",
      sorted ? `${column} ${gridSort!.dir === 1 ? "↑" : "↓"}` : column,
    );
    const meta = browseTable?.columns.find((candidate) => candidate.name === column);
    th.title = `${meta?.declType ? `${meta.declType}${meta.pk ? " · primary key" : ""}` : column} — click to sort`;
    th.addEventListener("click", () => {
      if (!gridSort || gridSort.column !== columnIndex) gridSort = { column: columnIndex, dir: 1 };
      else if (gridSort.dir === 1) gridSort = { column: columnIndex, dir: -1 };
      else gridSort = null;
      renderGrid(result, editable);
    });
    headRow.appendChild(th);
  });
  head.appendChild(headRow);
  table.appendChild(head);

  const body = document.createElement("tbody");
  const shownRows = visibleRows(result);
  shownRows.forEach((row, rowIndex) => {
    const tr = document.createElement("tr");
    if (editable) {
      const headCell = document.createElement("td");
      headCell.className = "sql-grid-rowhead";
      const deleteButton = el("button", "sql-row-delete", "×");
      deleteButton.type = "button";
      deleteButton.title = browsePkColumn === "__rowid" ? "Delete this row (by rowid)" : "Delete this row";
      deleteButton.addEventListener("click", () => void deleteRow(row));
      headCell.appendChild(deleteButton);
      tr.appendChild(headCell);
    }
    row.forEach((value, columnIndex) => {
      const cell = document.createElement("td");
      const isBlob = typeof value === "object" && value !== null;
      if (editable && browseTable && browsePkColumn && !isBlob) {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "sql-cell-input";
        input.value = formatSqlValue(value);
        if (value === null) input.placeholder = "NULL";
        input.setAttribute("aria-label", `${result.columns[columnIndex]} row ${rowIndex + 1}`);
        input.addEventListener("change", () => void saveCell(input, row, result.columns[columnIndex], value));
        cell.appendChild(input);
      } else {
        cell.textContent = formatSqlValue(value);
        if (value === null) cell.classList.add("sql-null");
      }
      tr.appendChild(cell);
    });
    body.appendChild(tr);
  });
  table.appendChild(body);
  wrap.appendChild(table);
  $("sql-grid-count").textContent = result.rows.length
    ? `${shownRows.length} of ${result.rows.length} rows`
    : "";
  if (chartOn) wrap.appendChild(renderChart(result));
  if (result.truncated) {
    wrap.appendChild(el("div", "sql-empty", "Showing the first 1,000 rows. Refine with a WHERE clause or LIMIT/OFFSET in the query editor."));
  }
  if (!shownRows.length) {
    wrap.appendChild(el("div", "sql-empty", result.rows.length ? "No rows match the filter." : "No rows."));
  }
}

async function saveCell(input: HTMLInputElement, row: SqlValue[], column: string, previous: SqlValue) {
  if (!dbPath || !browseTable || !browsePkColumn) return;
  const nextText = input.value;
  if (formatSqlValue(previous) === nextText && !(previous === null && nextText.trim().toUpperCase() === "NULL")) {
    return;
  }
  const pkValue = browsePkIndex >= 0 ? row[browsePkIndex] : null;
  if (pkValue === null || pkValue === undefined) {
    setStatus("Cannot identify this row for editing (missing key value).", true);
    input.value = formatSqlValue(previous);
    return;
  }
  try {
    const changed = await invoke<number>("sql_update_cell", {
      path: dbPath,
      table: browseTable.name,
      column,
      pkColumnName: browsePkColumn,
      pkValue,
      value: parseCellValue(nextText),
    });
    if (changed === 0) {
      setStatus("No row matched that key — the grid was refreshed.", true);
      input.value = formatSqlValue(previous);
      await browse(browseTable);
      return;
    }
    setStatus(`Saved ${browseTable.name}.${column}.`);
  } catch (error) {
    setStatus(String(error), true);
    input.value = formatSqlValue(previous);
  }
}

async function deleteRow(row: SqlValue[]) {
  if (!dbPath || !browseTable || !browsePkColumn || browsePkIndex < 0) return;
  const pkValue = row[browsePkIndex];
  try {
    await invoke("sql_delete_row", {
      path: dbPath,
      table: browseTable.name,
      pkColumnName: browsePkColumn,
      pkValue,
    });
    setStatus("Row deleted.");
    await refreshSchema();
    await browse(browseTable);
  } catch (error) {
    setStatus(String(error), true);
  }
}

async function insertRow() {
  if (!dbPath || !browseTable) return;
  try {
    await invoke("sql_insert_row", { path: dbPath, table: browseTable.name });
    setStatus("Row inserted with column defaults.");
    await refreshSchema();
    await browse(browseTable);
  } catch (error) {
    setStatus(String(error), true);
  }
}

async function refreshSchema() {
  if (!dbPath) return;
  schema = await invoke<SqlSchema>("sql_open", { path: dbPath });
  $("sql-db-name").textContent = dbPath.split(/[\\/]/).pop() ?? dbPath;
  $("sql-db-name").title = dbPath;
  if (browseTable) {
    browseTable = schema.tables.find((table) => table.name === browseTable?.name) ?? null;
  }
  renderSchema();
}

function resetGridViewState(): void {
  gridSort = null;
  gridFilter = "";
  const filterInput = document.getElementById("sql-filter") as HTMLInputElement | null;
  if (filterInput) filterInput.value = "";
}

async function runQuery(override?: string) {
  if (!dbPath) {
    setStatus("Open or create a database first.", true);
    return;
  }
  const text = (override ?? (sql("sql-editor") as HTMLTextAreaElement).value).trim();
  if (!text) {
    setStatus("Write a SQL statement first.", true);
    return;
  }
  browseTable = null;
  browsePkColumn = null;
  browsePkIndex = -1;
  resetGridViewState();
  renderSchema();
  setBusy(true);
  const started = performance.now();
  try {
    const result = await invoke<SqlQueryResult>("sql_query", { path: dbPath, sql: text });
    const ms = Math.round(performance.now() - started);
    renderGrid(result, false);
    setStatus(result.columns.length
      ? `${result.rows.length} rows in ${ms} ms${result.truncated ? " (truncated at 1,000)" : ""}.`
      : `${result.affected} changed in ${ms} ms.`);
    if (!override) recordSqlHistory(text);
    if (!result.columns.length) await refreshSchema();
  } catch (error) {
    setStatus(String(error), true);
  } finally {
    setBusy(false);
  }
}

async function runExplain(): Promise<void> {
  const text = (sql("sql-editor") as HTMLTextAreaElement).value.trim().replace(/;\s*$/, "");
  if (!text) {
    setStatus("Write a SQL statement first.", true);
    return;
  }
  await runQuery(`EXPLAIN QUERY PLAN ${text}`);
}

async function exportGrid(format: "csv" | "json"): Promise<void> {
  if (!gridResult) {
    setStatus("Run a query first, then export its rows.", true);
    return;
  }
  const rows = visibleRows(gridResult);
  const text = format === "csv"
    ? sqlRowsToCsv(gridResult.columns, rows)
    : sqlRowsToJson(gridResult.columns, rows);
  const picked = await save({
    defaultPath: `query-result.${format}`,
    filters: [{ name: format === "csv" ? "CSV" : "JSON", extensions: [format] }],
  });
  if (typeof picked !== "string") return;
  try {
    await writeBytes(picked, new TextEncoder().encode(text));
    setStatus(`Exported ${rows.length} rows.`);
  } catch (error) {
    setStatus(String(error), true);
  }
}

async function openDatabase(path: string) {
  dbPath = path;
  browseTable = null;
  browsePkColumn = null;
  browsePkIndex = -1;
  try {
    await refreshSchema();
    const wrap = $("sql-grid-wrap");
    wrap.textContent = "";
    wrap.appendChild(el("div", "sql-empty", "Pick a table on the left to browse and edit it, or write a query above."));
    setStatus(`Opened ${path.split(/[\\/]/).pop() ?? path}.`);
  } catch (error) {
    dbPath = null;
    schema = null;
    $("sql-db-name").textContent = "No database";
    renderSchema();
    setStatus(String(error), true);
  }
}

export function openSqlWorkbench(): void {
  initSqlWorkbench();
  const dialog = openModalDialog("sql-workbench");
  if (dialog && !dbPath) {
    setStatus("Open or create a SQLite database to begin.");
  }
}

export function initSqlWorkbench(): void {
  if (initialized) return;
  initialized = true;
  renderSchema();

  $("sql-open-db").addEventListener("click", () => {
    void (async () => {
      const picked = await open({
        multiple: false,
        filters: [{ name: "SQLite databases", extensions: ["db", "sqlite", "sqlite3", "db3"] }],
      });
      if (typeof picked === "string") await openDatabase(picked);
    })();
  });
  $("sql-new-db").addEventListener("click", () => {
    void (async () => {
      const picked = await save({
        defaultPath: "database.db",
        filters: [{ name: "SQLite databases", extensions: ["db", "sqlite"] }],
      });
      if (typeof picked !== "string") return;
      try {
        schema = await invoke<SqlSchema>("sql_create", { path: picked });
        dbPath = picked;
        browseTable = null;
        $("sql-grid-wrap").textContent = "";
        $("sql-grid-wrap").appendChild(el("div", "sql-empty", "New empty database. Create a table from the query editor, e.g. CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT);"));
        await refreshSchema();
        setStatus("Database created.");
      } catch (error) {
        setStatus(String(error), true);
      }
    })();
  });
  $("sql-refresh").addEventListener("click", () => {
    void refreshSchema()
      .then(() => setStatus("Schema refreshed."))
      .catch((error: unknown) => setStatus(String(error), true));
  });
  $("sql-run").addEventListener("click", () => void runQuery());
  $("sql-explain").addEventListener("click", () => void runExplain());
  $("sql-export-csv").addEventListener("click", () => void exportGrid("csv"));
  $("sql-export-json").addEventListener("click", () => void exportGrid("json"));
  $("sql-chart").addEventListener("click", () => {
    chartOn = !chartOn;
    const button = $("sql-chart") as HTMLButtonElement;
    button.setAttribute("aria-pressed", String(chartOn));
    button.classList.toggle("active", chartOn);
    if (gridResult) renderGrid(gridResult, browsePkColumn !== null);
  });
  $("sql-filter").addEventListener("input", (event) => {
    gridFilter = (event.currentTarget as HTMLInputElement).value;
    if (gridResult) renderGrid(gridResult, browsePkColumn !== null);
  });
  renderSqlHistory();
  $("sql-insert-row").addEventListener("click", () => void insertRow());
  $("sql-workbench-close").addEventListener("click", () => {
    ($("sql-workbench") as HTMLDialogElement).close();
  });
  (sql("sql-editor") as HTMLTextAreaElement).addEventListener("keydown", (event) => {
    const keyboard = event as KeyboardEvent;
    if ((keyboard.ctrlKey || keyboard.metaKey) && keyboard.key === "Enter") {
      keyboard.preventDefault();
      void runQuery();
    }
  });
}
