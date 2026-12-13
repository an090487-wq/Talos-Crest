//! Built-in SQLite workbench for Talos Crest: schema browsing, query
//! execution, and spreadsheet-style cell writes against a database file the
//! user picked. Uses the bundled rusqlite already linked for Chronicle — no
//! system `sqlite3` binary required. The webview is trusted (Talos threat
//! model); identifiers are still validated against the live schema and
//! values are always bound parameters, never string-interpolated.

use rusqlite::{types::Value as SqlValue, Connection, OpenFlags};
use serde::Serialize;
use std::path::Path;

const MAX_RESULT_ROWS: usize = 1_000;
const MAX_CELL_CHARS: usize = 100_000;
const MAX_STATEMENTS: usize = 50;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SqlColumn {
    pub name: String,
    pub decl_type: String,
    pub not_null: bool,
    pub pk: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SqlForeignKey {
    pub column: String,
    pub references_table: String,
    pub references_column: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SqlTable {
    pub name: String,
    pub kind: String,
    pub columns: Vec<SqlColumn>,
    pub row_count: i64,
    pub foreign_keys: Vec<SqlForeignKey>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SqlSchema {
    pub tables: Vec<SqlTable>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SqlQueryResult {
    pub columns: Vec<String>,
    pub rows: Vec<Vec<serde_json::Value>>,
    pub affected: u64,
    pub truncated: bool,
}

fn open_existing(path: &str) -> Result<Connection, String> {
    Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|error| format!("could not open database {path}: {error}"))
}

fn quote_ident(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

fn value_to_json(value: &SqlValue) -> serde_json::Value {
    match value {
        SqlValue::Null => serde_json::Value::Null,
        SqlValue::Integer(number) => serde_json::json!(*number),
        SqlValue::Real(number) => serde_json::Number::from_f64(*number)
            .map(serde_json::Value::Number)
            .unwrap_or_else(|| serde_json::json!(number.to_string())),
        SqlValue::Text(text) => {
            if text.chars().count() > MAX_CELL_CHARS {
                serde_json::json!(format!(
                    "{}…",
                    text.chars().take(MAX_CELL_CHARS).collect::<String>()
                ))
            } else {
                serde_json::Value::String(text.clone())
            }
        }
        SqlValue::Blob(bytes) => serde_json::json!({
            "$blob": bytes.len(),
            "hex": bytes.iter().take(32).map(|byte| format!("{byte:02x}")).collect::<String>(),
        }),
    }
}

fn json_to_sql(value: &serde_json::Value) -> rusqlite::types::Value {
    match value {
        serde_json::Value::Null => SqlValue::Null,
        serde_json::Value::Bool(flag) => SqlValue::Integer(i64::from(*flag)),
        serde_json::Value::Number(number) => {
            if let Some(integer) = number.as_i64() {
                SqlValue::Integer(integer)
            } else if let Some(real) = number.as_f64() {
                SqlValue::Real(real)
            } else {
                SqlValue::Text(number.to_string())
            }
        }
        serde_json::Value::String(text) => SqlValue::Text(text.clone()),
        other => SqlValue::Text(other.to_string()),
    }
}

fn schema_of(conn: &Connection) -> Result<SqlSchema, String> {
    let mut stmt = conn
        .prepare(
            "SELECT name, type FROM sqlite_master \
             WHERE name NOT LIKE 'sqlite_%' AND type IN ('table', 'view') \
             ORDER BY type DESC, name ASC",
        )
        .map_err(|error| format!("could not read database schema: {error}"))?;
    let entries: Vec<(String, String)> = stmt
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("could not read database schema: {error}"))?;
    drop(stmt);

    let mut tables = Vec::new();
    for (name, kind) in entries {
        let mut info = conn
            .prepare(&format!("PRAGMA table_info({})", quote_ident(&name)))
            .map_err(|error| format!("could not read columns of {name}: {error}"))?;
        let columns: Vec<SqlColumn> = info
            .query_map([], |row| {
                Ok(SqlColumn {
                    name: row.get(1)?,
                    decl_type: row.get(2).unwrap_or_default(),
                    not_null: row.get::<_, i64>(3).unwrap_or(0) != 0,
                    pk: row.get::<_, i64>(5).unwrap_or(0) > 0,
                })
            })
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("could not read columns of {name}: {error}"))?;
        drop(info);

        let row_count: i64 = conn
            .query_row(&format!("SELECT COUNT(*) FROM {}", quote_ident(&name)), [], |row| {
                row.get(0)
            })
            .unwrap_or(-1);

        let mut fk_stmt = conn
            .prepare(&format!("PRAGMA foreign_key_list({})", quote_ident(&name)))
            .map_err(|error| format!("could not read foreign keys of {name}: {error}"))?;
        let foreign_keys: Vec<SqlForeignKey> = fk_stmt
            .query_map([], |row| {
                Ok(SqlForeignKey {
                    column: row.get(3)?,
                    references_table: row.get(2)?,
                    references_column: row.get::<_, String>(4).unwrap_or_default(),
                })
            })
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("could not read foreign keys of {name}: {error}"))?;
        drop(fk_stmt);

        tables.push(SqlTable {
            name,
            kind,
            columns,
            row_count,
            foreign_keys,
        });
    }
    Ok(SqlSchema { tables })
}

fn find_table<'a>(schema: &'a SqlSchema, name: &str) -> Result<&'a SqlTable, String> {
    schema
        .tables
        .iter()
        .find(|table| table.name == name)
        .ok_or_else(|| format!("no table or view named {name} in this database"))
}

fn pk_column(table: &SqlTable, requested: &str) -> Result<String, String> {
    if requested == "__rowid" {
        return Ok("rowid".to_string());
    }
    if table.columns.iter().any(|column| column.name == requested) {
        Ok(requested.to_string())
    } else {
        Err(format!(
            "{} has no column named {requested} to key the row by",
            table.name
        ))
    }
}

/// Executes a SQL script against a fresh in-memory database, formatted like
/// the sqlite3 CLI's default list mode (`|` separators, empty NULLs). This
/// backs Talos's SQL Run: no system `sqlite3` binary is required because the
/// engine is bundled with the app. Execution stops at the first error, like
/// the CLI with default settings, keeping rows already produced on stdout.
pub(crate) fn run_sql_memory(script: &str) -> (String, String, i32) {
    let conn = match Connection::open_in_memory() {
        Ok(conn) => conn,
        Err(error) => return (String::new(), format!("could not open in-memory database: {error}\n"), -1),
    };
    let mut stdout = String::new();
    for statement in split_statements(script) {
        let mut stmt = match conn.prepare(&statement) {
            Ok(stmt) => stmt,
            Err(error) => return (stdout, format!("Error: {error}\n"), 1),
        };
        if stmt.column_count() > 0 {
            let column_count = stmt.column_count();
            let mut query = match stmt.query([]) {
                Ok(query) => query,
                Err(error) => return (stdout, format!("Error: {error}\n"), 1),
            };
            loop {
                match query.next() {
                    Ok(Some(row)) => {
                        let cells: Vec<String> = (0..column_count)
                            .map(|index| match row.get::<_, SqlValue>(index) {
                                Ok(SqlValue::Null) => String::new(),
                                Ok(SqlValue::Integer(n)) => n.to_string(),
                                Ok(SqlValue::Real(n)) => {
                                    if n.fract() == 0.0 && n.is_finite() {
                                        format!("{n:.1}")
                                    } else {
                                        format!("{n}")
                                    }
                                }
                                Ok(SqlValue::Text(text)) => text,
                                Ok(SqlValue::Blob(bytes)) => {
                                    String::from_utf8_lossy(&bytes).into_owned()
                                }
                                Err(_) => String::new(),
                            })
                            .collect();
                        stdout.push_str(&cells.join("|"));
                        stdout.push('\n');
                    }
                    Ok(None) => break,
                    Err(error) => return (stdout, format!("Error: {error}\n"), 1),
                }
            }
        } else if let Err(error) = stmt.execute([]) {
            return (stdout, format!("Error: {error}\n"), 1);
        }
    }
    (stdout, String::new(), 0)
}

#[tauri::command]
pub(crate) async fn sql_open(path: String) -> Result<SqlSchema, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let conn = open_existing(&path)?;
        schema_of(&conn)
    })
    .await
    .map_err(|error| format!("database task failed: {error}"))?
}

#[tauri::command]
pub(crate) async fn sql_create(path: String) -> Result<SqlSchema, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if Path::new(&path).exists() {
            return Err(format!("{path} already exists; open it instead"));
        }
        let conn = Connection::open_with_flags(
            &path,
            OpenFlags::SQLITE_OPEN_READ_WRITE
                | OpenFlags::SQLITE_OPEN_CREATE
                | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )
        .map_err(|error| format!("could not create database {path}: {error}"))?;
        // Force the file header to be written so the new database is real
        // even before the first user statement.
        conn.execute_batch("CREATE TABLE _talos_workbench(note TEXT); DROP TABLE _talos_workbench;")
            .map_err(|error| format!("could not initialize database: {error}"))?;
        schema_of(&conn)
    })
    .await
    .map_err(|error| format!("database task failed: {error}"))?
}

/// Splits a SQL script on top-level semicolons, respecting single-quoted
/// strings (with '' escapes), quoted identifiers, and both comment forms.
pub(crate) fn split_statements(sql: &str) -> Vec<String> {
    let mut statements = Vec::new();
    let mut current = String::new();
    let chars: Vec<char> = sql.chars().collect();
    let mut index = 0usize;
    while index < chars.len() {
        let ch = chars[index];
        match ch {
            '\'' | '"' | '`' => {
                current.push(ch);
                index += 1;
                while index < chars.len() {
                    let inner = chars[index];
                    current.push(inner);
                    index += 1;
                    if inner == ch {
                        if chars.get(index) == Some(&ch) {
                            current.push(ch);
                            index += 1;
                            continue;
                        }
                        break;
                    }
                }
            }
            '-' if chars.get(index + 1) == Some(&'-') => {
                while index < chars.len() && chars[index] != '\n' {
                    current.push(chars[index]);
                    index += 1;
                }
            }
            '/' if chars.get(index + 1) == Some(&'*') => {
                current.push(chars[index]);
                current.push(chars[index + 1]);
                index += 2;
                while index < chars.len() {
                    current.push(chars[index]);
                    if chars[index] == '*' && chars.get(index + 1) == Some(&'/') {
                        current.push('/');
                        index += 2;
                        break;
                    }
                    index += 1;
                }
            }
            ';' => {
                current.push(ch);
                statements.push(std::mem::take(&mut current));
                index += 1;
            }
            _ => {
                current.push(ch);
                index += 1;
            }
        }
    }
    if !current.trim().is_empty() {
        statements.push(current);
    }
    statements
        .into_iter()
        .map(|statement| statement.trim().trim_end_matches(';').trim().to_string())
        .filter(|statement| {
            // Drop chunks that are only comments/whitespace (e.g. a trailing
            // block comment after the final semicolon).
            let mut without_block = statement.clone();
            while let Some(start) = without_block.find("/*") {
                match without_block[start + 2..].find("*/") {
                    Some(relative) => without_block.replace_range(start..start + 2 + relative + 2, " "),
                    None => {
                        without_block.truncate(start);
                        break;
                    }
                }
            }
            without_block
                .lines()
                .map(|line| line.split("--").next().unwrap_or(""))
                .any(|line| !line.trim().is_empty())
        })
        .collect()
}

#[tauri::command]
pub(crate) async fn sql_query(path: String, sql: String) -> Result<SqlQueryResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let conn = open_existing(&path)?;
        let statements = split_statements(&sql);
        if statements.len() > MAX_STATEMENTS {
            return Err(format!(
                "too many statements in one run (limit {MAX_STATEMENTS})"
            ));
        }
        let mut columns: Vec<String> = Vec::new();
        let mut rows: Vec<Vec<serde_json::Value>> = Vec::new();
        let mut affected: u64 = 0;
        let mut truncated = false;

        for statement in &statements {
            let mut stmt = conn
                .prepare(statement)
                .map_err(|error| format!("SQL error: {error}"))?;
            if stmt.column_count() > 0 {
                columns = stmt
                    .column_names()
                    .map(|name| name.to_string())
                    .collect();
                let mut result_rows = Vec::new();
                let mut query = stmt
                    .query([])
                    .map_err(|error| format!("SQL error: {error}"))?;
                while let Some(row) = query
                    .next()
                    .map_err(|error| format!("SQL error: {error}"))?
                {
                    if result_rows.len() >= MAX_RESULT_ROWS {
                        truncated = true;
                        break;
                    }
                    result_rows.push(
                        (0..columns.len())
                            .map(|index| value_to_json(&row.get(index).unwrap_or(SqlValue::Null)))
                            .collect(),
                    );
                }
                drop(query);
                drop(stmt);
                rows = result_rows;
            } else {
                affected += stmt
                    .execute([])
                    .map_err(|error| format!("SQL error: {error}"))? as u64;
                drop(stmt);
            }
        }
        Ok(SqlQueryResult {
            columns,
            rows,
            affected,
            truncated,
        })
    })
    .await
    .map_err(|error| format!("database task failed: {error}"))?
}

#[tauri::command]
pub(crate) async fn sql_update_cell(
    path: String,
    table: String,
    column: String,
    pk_column_name: String,
    pk_value: serde_json::Value,
    value: Option<serde_json::Value>,
) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let conn = open_existing(&path)?;
        let schema = schema_of(&conn)?;
        let found = find_table(&schema, &table)?;
        if !found.columns.iter().any(|col| col.name == column) {
            return Err(format!("{table} has no column named {column}"));
        }
        let pk = pk_column(found, &pk_column_name)?;
        let sql = format!(
            "UPDATE {} SET {} = ?1 WHERE {} = ?2",
            quote_ident(&found.name),
            quote_ident(&column),
            quote_ident(&pk),
        );
        let affected = conn
            .execute(
                &sql,
                rusqlite::params![
                    json_to_sql(value.as_ref().unwrap_or(&serde_json::Value::Null)),
                    json_to_sql(&pk_value),
                ],
            )
            .map_err(|error| format!("SQL error: {error}"))?;
        Ok(affected as u64)
    })
    .await
    .map_err(|error| format!("database task failed: {error}"))?
}

#[tauri::command]
pub(crate) async fn sql_insert_row(path: String, table: String) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let conn = open_existing(&path)?;
        let schema = schema_of(&conn)?;
        let found = find_table(&schema, &table)?;
        let sql = format!("INSERT INTO {} DEFAULT VALUES", quote_ident(&found.name));
        let affected = conn
            .execute(&sql, [])
            .map_err(|error| format!("SQL error: {error}"))?;
        Ok(affected as u64)
    })
    .await
    .map_err(|error| format!("database task failed: {error}"))?
}

#[tauri::command]
pub(crate) async fn sql_delete_row(
    path: String,
    table: String,
    pk_column_name: String,
    pk_value: serde_json::Value,
) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let conn = open_existing(&path)?;
        let schema = schema_of(&conn)?;
        let found = find_table(&schema, &table)?;
        let pk = pk_column(found, &pk_column_name)?;
        let sql = format!(
            "DELETE FROM {} WHERE {} = ?1",
            quote_ident(&found.name),
            quote_ident(&pk),
        );
        let affected = conn
            .execute(&sql, rusqlite::params![json_to_sql(&pk_value)])
            .map_err(|error| format!("SQL error: {error}"))?;
        Ok(affected as u64)
    })
    .await
    .map_err(|error| format!("database task failed: {error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_db(label: &str) -> (std::path::PathBuf, String) {
        let path = std::env::temp_dir().join(format!(
            "talos-sqlwork-{label}-{}-{}.db",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = std::fs::remove_file(&path);
        let text = path.to_string_lossy().into_owned();
        (path, text)
    }

    fn run<F: std::future::Future>(future: F) -> F::Output {
        tauri::async_runtime::block_on(future)
    }

    #[test]
    fn statement_splitter_respects_strings_and_comments() {
        let parts = split_statements(
            "CREATE TABLE t (x TEXT); INSERT INTO t VALUES ('a;b''c'); -- tail;comment\nSELECT * FROM t; /* done; */",
        );
        assert_eq!(parts.len(), 3);
        assert!(parts[1].contains("'a;b''c'"));
    }

    #[test]
    fn workbench_round_trip_schema_query_and_cell_writes() {
        run(async {
        let (path, db) = temp_db("roundtrip");
        let created = sql_create(db.clone()).await.unwrap();
        assert!(created.tables.is_empty());

        let made = sql_query(
            db.clone(),
            "CREATE TABLE students (id INTEGER PRIMARY KEY, name TEXT NOT NULL, score REAL, note TEXT);\
             INSERT INTO students VALUES (1, 'Asha', 91.5, NULL), (2, 'Ravi', 72, 'repeat');\
             SELECT id, name FROM students ORDER BY id;"
                .to_string(),
        )
        .await
        .unwrap();
        assert_eq!(made.columns, vec!["id", "name"]);
        assert_eq!(made.rows.len(), 2);
        assert_eq!(made.rows[0][1], serde_json::json!("Asha"));

        let schema = sql_open(db.clone()).await.unwrap();
        assert_eq!(schema.tables.len(), 1);
        let table = &schema.tables[0];
        assert_eq!(table.row_count, 2);
        assert!(table.columns.iter().any(|c| c.name == "id" && c.pk));
        assert!(table.columns.iter().any(|c| c.name == "name" && c.not_null));

        // Spreadsheet cell write: score 91.5 -> 95, keyed by primary key.
        let changed = sql_update_cell(
            db.clone(),
            "students".into(),
            "score".into(),
            "id".into(),
            serde_json::json!(1),
            Some(serde_json::json!(95)),
        )
        .await
        .unwrap();
        assert_eq!(changed, 1);

        // NULL literal round-trips through the JSON binding.
        let changed = sql_update_cell(
            db.clone(),
            "students".into(),
            "note".into(),
            "id".into(),
            serde_json::json!(2),
            Some(serde_json::Value::Null),
        )
        .await
        .unwrap();
        assert_eq!(changed, 1);

        let check = sql_query(db.clone(), "SELECT score, note FROM students WHERE id = 1".into())
            .await
            .unwrap();
        assert_eq!(check.rows[0][0], serde_json::json!(95.0));

        // Unknown identifiers are rejected against the live schema.
        assert!(
            sql_update_cell(
                db.clone(),
                "students".into(),
                "missing".into(),
                "id".into(),
                serde_json::json!(1),
                Some(serde_json::json!(1)),
            )
            .await
            .is_err()
        );
        assert!(
            sql_update_cell(
                db.clone(),
                "nope".into(),
                "score".into(),
                "id".into(),
                serde_json::json!(1),
                Some(serde_json::json!(1)),
            )
            .await
            .is_err()
        );

        let inserted = sql_insert_row(db.clone(), "students".into()).await;
        // DEFAULT VALUES fails here because name is NOT NULL without a
        // default — the error must surface, not corrupt the table.
        assert!(inserted.is_err());

        let deleted = sql_delete_row(
            db.clone(),
            "students".into(),
            "id".into(),
            serde_json::json!(2),
        )
        .await
        .unwrap();
        assert_eq!(deleted, 1);

        let _ = std::fs::remove_file(&path);
        });
    }

    #[test]
    fn schema_reports_foreign_keys() {
        run(async {
            let (path, db) = temp_db("fk");
            let _ = sql_create(db.clone()).await.unwrap();
            sql_query(
                db.clone(),
                "CREATE TABLE authors (id INTEGER PRIMARY KEY, name TEXT);\
                 CREATE TABLE books (id INTEGER PRIMARY KEY, author_id INTEGER REFERENCES authors(id), title TEXT);"
                    .to_string(),
            )
            .await
            .unwrap();
            let schema = sql_open(db.clone()).await.unwrap();
            let books = schema.tables.iter().find(|t| t.name == "books").expect("books table");
            assert_eq!(books.foreign_keys.len(), 1);
            assert_eq!(books.foreign_keys[0].column, "author_id");
            assert_eq!(books.foreign_keys[0].references_table, "authors");
            assert_eq!(books.foreign_keys[0].references_column, "id");
            let _ = std::fs::remove_file(&path);
        });
    }

    #[test]
    fn in_memory_sql_execution_matches_sqlite_list_mode() {
        let (stdout, stderr, code) = run_sql_memory(
            "CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT, score REAL);\n\
             INSERT INTO t VALUES (1, 'Asha', 91.5), (2, 'Ravi', NULL);\n\
             SELECT id, name, score FROM t ORDER BY id;",
        );
        assert_eq!(code, 0);
        assert_eq!(stderr, "");
        assert_eq!(stdout, "1|Asha|91.5\n2|Ravi|\n");

        let (stdout, stderr, code) =
            run_sql_memory("SELECT 1;\nSELECT * FROM missing;\nSELECT 2;");
        assert_eq!(code, 1);
        assert_eq!(stdout, "1\n");
        assert!(stderr.contains("missing"), "stderr was: {stderr}");
    }

    #[test]
    fn query_errors_surface_sqlite_messages() {
        run(async {
        let (_path, db) = temp_db("errors");
        let _ = std::fs::remove_file(&_path);
        let _ = sql_create(db.clone()).await.unwrap();
        let error = sql_query(db.clone(), "SELECT * FROM missing_table".into())
            .await
            .unwrap_err();
        assert!(error.contains("missing_table"), "error was: {error}");
        let _ = std::fs::remove_file(&_path);
        });
    }
}
