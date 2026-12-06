//! Language Server Protocol transport.
//!
//! Talos owns the language-server processes and speaks framed JSON-RPC over
//! their stdio. The webview implements the protocol semantics (initialize,
//! document sync, completion, hover, definition, formatting) in
//! `app/src/lsp.ts`; this module only spawns, frames, forwards and cleans up.
//!
//! A language server is only started when the language config names one and
//! the executable is actually present on this machine. Talos never claims
//! language intelligence that the installed toolchain cannot provide.

#[cfg(not(target_os = "android"))]
mod desktop {
    use std::{
        collections::HashMap,
        io::{BufRead, BufReader, Read, Write},
        path::{Path, PathBuf},
        process::{Child, ChildStdin, Command, Stdio},
        sync::{
            Mutex, OnceLock,
            atomic::{AtomicU64, Ordering},
        },
        thread,
    };

    use serde::Serialize;
    use tauri::{Emitter, Manager, WebviewWindow};

    const MESSAGE_EVENT: &str = "talos://lsp-message";
    const EXIT_EVENT: &str = "talos://lsp-exit";
    const MAX_MESSAGE_BYTES: usize = 32 * 1024 * 1024;

    static NEXT_SESSION: AtomicU64 = AtomicU64::new(1);

    /// Honest descriptor for the language server configured for a file.
    #[derive(Debug, Clone, Serialize)]
    pub struct LspServerInfo {
        pub language_id: String,
        pub language_name: String,
        pub command: String,
        pub args: Vec<String>,
        /// True only when the executable can actually be found on PATH.
        pub available: bool,
    }

    #[derive(Clone, Serialize)]
    struct LspMessageEvent {
        session: u64,
        message: serde_json::Value,
    }

    #[derive(Clone, Serialize)]
    struct LspExitEvent {
        session: u64,
        reason: String,
    }

    struct Session {
        child: Child,
        stdin: ChildStdin,
    }

    fn sessions() -> &'static Mutex<HashMap<u64, Session>> {
        static SESSIONS: OnceLock<Mutex<HashMap<u64, Session>>> = OnceLock::new();
        SESSIONS.get_or_init(|| Mutex::new(HashMap::new()))
    }

    /// Resolves an LSP command to a real executable without running it.
    fn server_program(command: &str) -> Option<PathBuf> {
        let command = command.trim();
        if command.is_empty() {
            return None;
        }
        let candidate = Path::new(command);
        if candidate.is_absolute() || candidate.components().count() > 1 {
            return candidate.is_file().then(|| candidate.to_path_buf());
        }
        #[cfg(windows)]
        {
            for name in [format!("{command}.exe"), command.to_string()] {
                if let Some(found) = crate::find_on_path(&name) {
                    return Some(found);
                }
            }
            None
        }
        #[cfg(not(windows))]
        {
            crate::find_on_path(command)
        }
    }

    /// Serializes one JSON-RPC value with the LSP `Content-Length` header.
    fn write_message<W: Write>(writer: &mut W, message: &serde_json::Value) -> std::io::Result<()> {
        let body = serde_json::to_vec(message)
            .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error))?;
        writer.write_all(format!("Content-Length: {}\r\n\r\n", body.len()).as_bytes())?;
        writer.write_all(&body)?;
        writer.flush()
    }

    /// Reads one framed JSON-RPC message. Returns `None` on a clean EOF.
    fn read_message<R: BufRead>(reader: &mut R) -> std::io::Result<Option<Vec<u8>>> {
        let mut content_length: Option<usize> = None;
        loop {
            let mut line = String::new();
            let read = reader.read_line(&mut line)?;
            if read == 0 {
                return Ok(None);
            }
            let header = line.trim_end_matches(['\r', '\n']);
            if header.is_empty() {
                break;
            }
            if let Some(value) = header.strip_prefix("Content-Length:") {
                content_length = value.trim().parse::<usize>().ok();
            }
        }
        let Some(length) = content_length else {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "language server message had no Content-Length header",
            ));
        };
        if length > MAX_MESSAGE_BYTES {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "language server message exceeded the size limit",
            ));
        }
        let mut body = vec![0u8; length];
        reader.read_exact(&mut body)?;
        Ok(Some(body))
    }

    fn drain(mut reader: impl Read) {
        let mut buffer = [0u8; 8192];
        // Logs are intentionally discarded: rust-analyzer and similar servers
        // are noisy, and an undrained pipe would eventually block the server.
        while let Ok(count) = reader.read(&mut buffer) {
            if count == 0 {
                break;
            }
        }
    }

    #[tauri::command]
    pub fn lsp_server_for_path(app: tauri::AppHandle, path: String) -> Option<LspServerInfo> {
        let resources = app.path().resource_dir().ok();
        let language =
            crate::resolve_language_for_path(resources.as_deref(), Path::new(&path)).ok()?;
        let config = language.lsp.as_ref()?;
        Some(LspServerInfo {
            language_id: language.id.clone(),
            language_name: language.name.clone(),
            command: config.command.clone(),
            args: config.args.clone(),
            available: server_program(&config.command).is_some(),
        })
    }

    #[tauri::command]
    pub fn lsp_start(
        window: WebviewWindow,
        app: tauri::AppHandle,
        language_id: String,
        root: Option<String>,
    ) -> Result<u64, String> {
        let resources = app.path().resource_dir().ok();
        let language =
            crate::resolve_language_for_source(resources.as_deref(), Some(&language_id), None)?;
        let config = language.lsp.clone().ok_or_else(|| {
            format!(
                "{} has no language server configured; only Talos local checks are available.",
                language.name
            )
        })?;
        let program = server_program(&config.command).ok_or_else(|| {
            format!(
                "{} language server '{}' is not installed on this machine.",
                language.name, config.command
            )
        })?;

        let mut command = Command::new(&program);
        command
            .args(&config.args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(root) = root.as_deref().map(Path::new).filter(|path| path.is_dir()) {
            command.current_dir(root);
        }
        // An AppImage exports mount-specific library paths. A language server
        // must see the normal system environment instead.
        #[cfg(unix)]
        {
            for key in [
                "PYTHONHOME",
                "PYTHONPATH",
                "LD_LIBRARY_PATH",
                "APPDIR",
                "APPIMAGE",
            ] {
                if std::env::var(key).is_ok_and(|value| value.contains(".mount_")) {
                    command.env_remove(key);
                }
            }
        }

        let mut child = command.spawn().map_err(|error| {
            format!(
                "could not start {} language server '{}': {error}",
                language.name, config.command
            )
        })?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "language server input pipe was unavailable".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "language server output pipe was unavailable".to_string())?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| "language server error pipe was unavailable".to_string())?;

        let session = NEXT_SESSION.fetch_add(1, Ordering::Relaxed);
        sessions()
            .lock()
            .map_err(|error| format!("language server state lock failed: {error}"))?
            .insert(session, Session { child, stdin });

        thread::spawn(move || drain(BufReader::new(stderr)));

        let message_window = window.clone();
        thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            let reason = loop {
                match read_message(&mut reader) {
                    Ok(Some(body)) => match serde_json::from_slice::<serde_json::Value>(&body) {
                        Ok(message) => {
                            let _ = message_window.emit(
                                MESSAGE_EVENT,
                                LspMessageEvent { session, message },
                            );
                        }
                        Err(error) => {
                            let _ = message_window.emit(
                                EXIT_EVENT,
                                LspExitEvent {
                                    session,
                                    reason: format!("language server sent invalid JSON: {error}"),
                                },
                            );
                            break "invalid protocol message".to_string();
                        }
                    },
                    Ok(None) => break "language server closed its output".to_string(),
                    Err(error) => break format!("language server read failed: {error}"),
                }
            };

            // Reap the process exactly once. `lsp_stop` may already have
            // removed it, in which case it also waited; skip the duplicate.
            if let Ok(mut map) = sessions().lock()
                && let Some(mut finished) = map.remove(&session)
            {
                let _ = finished.child.kill();
                let _ = finished.child.wait();
            }
            let _ = window.emit(EXIT_EVENT, LspExitEvent { session, reason });
        });

        Ok(session)
    }

    #[tauri::command]
    pub fn lsp_send(session: u64, message: serde_json::Value) -> Result<(), String> {
        let mut map = sessions()
            .lock()
            .map_err(|error| format!("language server state lock failed: {error}"))?;
        let active = map
            .get_mut(&session)
            .ok_or_else(|| "that language server session is no longer running".to_string())?;
        write_message(&mut active.stdin, &message)
            .map_err(|error| format!("could not send message to language server: {error}"))
    }

    #[tauri::command]
    pub fn lsp_stop(session: u64) -> Result<(), String> {
        let finished = sessions()
            .lock()
            .map_err(|error| format!("language server state lock failed: {error}"))?
            .remove(&session);
        if let Some(mut finished) = finished {
            let _ = finished.child.kill();
            let _ = finished.child.wait();
        }
        Ok(())
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::io::Cursor;

        #[test]
        fn framed_messages_round_trip() {
            let message = serde_json::json!({
                "jsonrpc": "2.0",
                "id": 7,
                "method": "initialize",
                "params": { "processId": null }
            });
            let mut buffer = Vec::new();
            write_message(&mut buffer, &message).unwrap();
            let mut reader = Cursor::new(buffer);
            let body = read_message(&mut reader).unwrap().unwrap();
            let decoded: serde_json::Value = serde_json::from_slice(&body).unwrap();
            assert_eq!(decoded, message);
            assert!(read_message(&mut reader).unwrap().is_none());
        }

        #[test]
        fn missing_content_length_is_an_error() {
            let mut reader = Cursor::new(b"X-Test: 1\r\n\r\n{}".to_vec());
            assert!(read_message(&mut reader).is_err());
        }

        #[test]
        fn oversized_messages_are_rejected_before_allocating() {
            let mut reader = Cursor::new(b"Content-Length: 999999999\r\n\r\n".to_vec());
            assert!(read_message(&mut reader).is_err());
        }
    }
}

#[cfg(target_os = "android")]
mod android {
    use serde::Serialize;
    use tauri::WebviewWindow;

    #[derive(Debug, Clone, Serialize)]
    pub struct LspServerInfo {
        pub language_id: String,
        pub language_name: String,
        pub command: String,
        pub args: Vec<String>,
        pub available: bool,
    }

    #[tauri::command]
    pub fn lsp_server_for_path(_app: tauri::AppHandle, _path: String) -> Option<LspServerInfo> {
        None
    }

    #[tauri::command]
    pub fn lsp_start(
        _window: WebviewWindow,
        _app: tauri::AppHandle,
        _language_id: String,
        _root: Option<String>,
    ) -> Result<u64, String> {
        Err("Language servers are not available in the Android build.".into())
    }

    #[tauri::command]
    pub fn lsp_send(_session: u64, _message: serde_json::Value) -> Result<(), String> {
        Err("Language servers are not available in the Android build.".into())
    }

    #[tauri::command]
    pub fn lsp_stop(_session: u64) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(not(target_os = "android"))]
pub use desktop::*;

#[cfg(target_os = "android")]
pub use android::*;
