//! Debug Adapter Protocol transport for the Python and Node.js debuggers.
//!
//! Talos owns the adapter processes; the webview implements DAP
//! semantics (initialize/launch/breakpoints/stack/variables) in
//! `app/src/debug.ts`. This module only spawns adapters, frames
//! messages over TCP sockets, forwards them, and cleans up.
//!
//! debugpy is resolved like other managed servers: a system install
//! (importable by the system python3) wins; otherwise Talos installs
//! it once into its data directory with pip. The JavaScript adapter is
//! Microsoft's standalone `dapDebugServer` (not published on npm), so
//! Talos downloads the pinned release tarball from GitHub once into
//! its data directory; a workspace-local `@vscode/js-debug` install
//! wins when present. js-debug's two-session launch flow needs extra
//! connections to the same adapter port, hence `dap_connect`.

/// Returned by `dap_start`: the transport session id plus the local
/// port the adapter listens on (the webview needs the port to open
/// follow-up connections for js-debug's child sessions).
#[derive(Clone, serde::Serialize)]
pub struct DapStartInfo {
    pub session: u64,
    pub port: u16,
}

#[cfg(not(target_os = "android"))]
mod desktop {
    use std::{
        collections::HashMap,
        io::{BufRead, BufReader, Write},
        net::TcpStream,
        path::{Path, PathBuf},
        process::{Child, Command, Stdio},
        sync::{
            Mutex, OnceLock,
            atomic::{AtomicU64, Ordering},
        },
        thread,
        time::Duration,
    };

    use serde::Serialize;
    use tauri::{Emitter, Manager, WebviewWindow};

    use super::DapStartInfo;

    const MESSAGE_EVENT: &str = "talos://dap-message";
    const EXIT_EVENT: &str = "talos://dap-exit";
    const MAX_MESSAGE_BYTES: usize = 32 * 1024 * 1024;

    static NEXT_SESSION: AtomicU64 = AtomicU64::new(1);

    #[derive(Clone, Serialize)]
    struct DapMessageEvent {
        session: u64,
        message: serde_json::Value,
    }

    #[derive(Clone, Serialize)]
    struct DapExitEvent {
        session: u64,
        reason: String,
    }

    struct Session {
        /// Owned adapter process, or `None` for extra connections to an
        /// adapter owned by another session (`dap_connect`).
        child: Option<Child>,
        writer: TcpStream,
    }

    /// Pinned js-debug standalone DAP server release. Bump deliberately:
    /// the tarball layout (`js-debug/src/dapDebugServer.js`) is assumed.
    const JS_DEBUG_DAP_URL: &str =
        "https://github.com/microsoft/vscode-js-debug/releases/download/v1.151.0/js-debug-dap-v1.151.0.tar.gz";
    const JS_DEBUG_MAX_DOWNLOAD_BYTES: usize = 64 * 1024 * 1024;

    fn sessions() -> &'static Mutex<HashMap<u64, Session>> {
        static SESSIONS: OnceLock<Mutex<HashMap<u64, Session>>> = OnceLock::new();
        SESSIONS.get_or_init(|| Mutex::new(HashMap::new()))
    }

    fn write_message<W: Write>(writer: &mut W, message: &serde_json::Value) -> std::io::Result<()> {
        let body = serde_json::to_vec(message)
            .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error))?;
        writer.write_all(format!("Content-Length: {}\r\n\r\n", body.len()).as_bytes())?;
        writer.write_all(&body)?;
        writer.flush()
    }

    fn read_message<R: BufRead>(reader: &mut R) -> std::io::Result<Option<serde_json::Value>> {
        let mut content_length: Option<usize> = None;
        loop {
            let mut line = String::new();
            let read = reader.read_line(&mut line)?;
            if read == 0 {
                return Ok(None);
            }
            let trimmed = line.trim();
            if trimmed.is_empty() {
                break;
            }
            if let Some(value) = trimmed.to_ascii_lowercase().strip_prefix("content-length:") {
                content_length = value.trim().parse().ok();
            }
        }
        let length = content_length
            .filter(|value| *value <= MAX_MESSAGE_BYTES)
            .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::InvalidData, "missing framing"))?;
        let mut body = vec![0u8; length];
        reader.read_exact(&mut body)?;
        Ok(Some(serde_json::from_slice(&body)?))
    }

    /// Resolves python3 plus (if needed) installs debugpy into the Talos
    /// data directory. Returns the interpreter and an optional PYTHONPATH
    /// entry for the managed install.
    fn dap_python_and_env(app: &tauri::AppHandle) -> Result<(PathBuf, Option<PathBuf>), String> {
        let python = crate::find_on_path("python3")
            .or_else(|| crate::find_on_path("python"))
            .ok_or_else(|| {
                "Python 3 was not found on PATH. Install Python 3, then start debugging again."
                    .to_string()
            })?;
        let system_ok = {
            let mut probe = Command::new(&python);
            probe.args(["-c", "import debugpy"]);
            crate::run_captured_bounded(probe, Duration::from_secs(10))
                .map(|out| out.code == 0)
                .unwrap_or(false)
        };
        if system_ok {
            return Ok((python, None));
        }
        let dir = app
            .path()
            .app_data_dir()
            .map_err(|error| format!("could not locate Talos data directory: {error}"))?
            .join("lsps")
            .join("debugpy");
        if dir.join("debugpy").is_dir() {
            return Ok((python, Some(dir)));
        }
        std::fs::create_dir_all(&dir)
            .map_err(|error| format!("could not create debugger directory: {error}"))?;
        let mut install = Command::new(&python);
        install.args([
            "-m",
            "pip",
            "install",
            "--target",
            &dir.to_string_lossy(),
            "--disable-pip-version-check",
            "debugpy",
        ]);
        let out = crate::run_captured_bounded(install, Duration::from_secs(300))
            .map_err(|error| format!("could not run pip installer: {error}"))?;
        if out.code != 0 {
            let mut detail = out.stderr;
            if detail.trim().is_empty() {
                detail = out.stdout;
            }
            let tail: String = detail.chars().rev().take(600).collect::<String>().chars().rev().collect();
            return Err(format!("debugpy install failed: {tail}"));
        }
        if dir.join("debugpy").is_dir() {
            Ok((python, Some(dir)))
        } else {
            Err("debugpy installed but its package directory was not found.".to_string())
        }
    }

    /// Joins a tar entry path onto `base`, rejecting absolute paths and
    /// any `..` component so a hostile archive cannot escape the target.
    pub(crate) fn safe_extract_path(base: &Path, entry_path: &Path) -> Option<PathBuf> {
        use std::path::Component;
        if entry_path.is_absolute() {
            return None;
        }
        let mut out = base.to_path_buf();
        for component in entry_path.components() {
            match component {
                Component::Normal(part) => out.push(part),
                Component::CurDir => {}
                _ => return None,
            }
        }
        Some(out)
    }

    fn js_debug_entry_in(dir: &Path) -> Option<PathBuf> {
        let direct = dir.join("src").join("dapDebugServer.js");
        if direct.is_file() {
            return Some(direct);
        }
        let nested = dir.join("js-debug").join("src").join("dapDebugServer.js");
        if nested.is_file() {
            return Some(nested);
        }
        None
    }

    fn extract_js_debug_tarball(bytes: &[u8], target: &Path) -> Result<PathBuf, String> {
        std::fs::create_dir_all(target)
            .map_err(|error| format!("could not create js-debug directory: {error}"))?;
        let reader = std::io::Cursor::new(bytes);
        let gz = flate2::read::GzDecoder::new(reader);
        let mut archive = tar::Archive::new(gz);
        let mut extracted = 0usize;
        for entry in archive
            .entries()
            .map_err(|error| format!("could not read js-debug archive: {error}"))?
        {
            let mut entry =
                entry.map_err(|error| format!("could not read js-debug archive entry: {error}"))?;
            let rel = entry
                .path()
                .map_err(|error| format!("bad path in js-debug archive: {error}"))?
                .into_owned();
            let dest = safe_extract_path(target, &rel)
                .ok_or_else(|| "js-debug archive contains an unsafe path".to_string())?;
            if entry.header().entry_type().is_file() {
                if let Some(parent) = dest.parent() {
                    std::fs::create_dir_all(parent)
                        .map_err(|error| format!("could not create js-debug directory: {error}"))?;
                }
                entry
                    .unpack(&dest)
                    .map_err(|error| format!("could not extract js-debug: {error}"))?;
                extracted += 1;
            }
        }
        if extracted == 0 {
            return Err("js-debug archive contained no files".to_string());
        }
        js_debug_entry_in(target)
            .ok_or_else(|| "js-debug installed but dapDebugServer.js was not found".to_string())
    }

    /// Resolves node plus the js-debug standalone adapter entry point:
    /// a workspace-local install wins, then the Talos-managed download.
    fn dap_node_and_entry(
        app: &tauri::AppHandle,
        root: Option<&str>,
    ) -> Result<(PathBuf, PathBuf), String> {
        let node = crate::find_on_path("node")
            .or_else(|| crate::find_on_path("node.exe"))
            .ok_or_else(|| {
                "Node.js was not found on PATH. Install Node.js, then start debugging again."
                    .to_string()
            })?;
        if let Some(root) = root.map(Path::new).filter(|path| path.is_dir()) {
            if let Some(entry) = js_debug_entry_in(
                &root
                    .join("node_modules")
                    .join("@vscode")
                    .join("js-debug"),
            ) {
                return Ok((node, entry));
            }
        }
        let dir = app
            .path()
            .app_data_dir()
            .map_err(|error| format!("could not locate Talos data directory: {error}"))?
            .join("lsps")
            .join("js-debug");
        if let Some(entry) = js_debug_entry_in(&dir) {
            return Ok((node, entry));
        }
        // One-time managed download of the pinned standalone server.
        let bytes = tauri::async_runtime::block_on(async {
            let client = reqwest::Client::builder()
                .timeout(Duration::from_secs(120))
                .build()
                .map_err(|error| format!("could not build HTTP client: {error}"))?;
            let response = client
                .get(JS_DEBUG_DAP_URL)
                .send()
                .await
                .map_err(|error| format!("js-debug download failed: {error}"))?;
            if !response.status().is_success() {
                return Err(format!(
                    "js-debug download failed with HTTP {}",
                    response.status()
                ));
            }
            let bytes = response
                .bytes()
                .await
                .map_err(|error| format!("js-debug download failed: {error}"))?;
            Ok::<_, String>(bytes)
        })?;
        if bytes.len() > JS_DEBUG_MAX_DOWNLOAD_BYTES {
            return Err("js-debug download exceeded the size limit".to_string());
        }
        let entry = extract_js_debug_tarball(&bytes, &dir)?;
        Ok((node, entry))
    }

    fn reserve_local_port() -> Result<u16, String> {
        let listener = std::net::TcpListener::bind("127.0.0.1:0")
            .map_err(|error| format!("could not reserve a local port for the debugger: {error}"))?;
        listener
            .local_addr()
            .map(|addr| addr.port())
            .map_err(|error| format!("could not read local port: {error}"))
    }

    fn connect_with_deadline(child: &mut Child, port: u16, label: &str) -> Result<TcpStream, String> {
        let deadline = std::time::Instant::now() + Duration::from_secs(15);
        loop {
            if let Ok(Some(_)) = child.try_wait() {
                return Err(format!(
                    "{label} adapter exited during startup. Check the install in a terminal, then try again."
                ));
            }
            match TcpStream::connect(("127.0.0.1", port)) {
                Ok(stream) => return Ok(stream),
                Err(_) => {
                    if std::time::Instant::now() > deadline {
                        let _ = child.kill();
                        return Err(format!("{label} adapter did not start listening in time."));
                    }
                    std::thread::sleep(Duration::from_millis(150));
                }
            }
        }
    }

    fn register_session(
        window: &WebviewWindow,
        child: Option<Child>,
        stream: TcpStream,
    ) -> Result<u64, String> {
        let _ = stream.set_read_timeout(None);
        let reader_stream = stream
            .try_clone()
            .map_err(|error| format!("could not clone debugger connection: {error}"))?;
        let session = NEXT_SESSION.fetch_add(1, Ordering::Relaxed);
        sessions()
            .lock()
            .map_err(|_| "debugger state lock failed".to_string())?
            .insert(session, Session { child, writer: stream });
        let message_window = window.clone();
        thread::spawn(move || {
            let mut reader = BufReader::new(reader_stream);
            let reason = loop {
                match read_message(&mut reader) {
                    Ok(Some(message)) => {
                        let _ = message_window.emit(
                            MESSAGE_EVENT,
                            DapMessageEvent { session, message },
                        );
                    }
                    Ok(None) => break "debug adapter closed its output".to_string(),
                    Err(error) => break format!("debug adapter read failed: {error}"),
                }
            };
            if let Ok(mut map) = sessions().lock() {
                if let Some(finished) = map.remove(&session) {
                    if let Some(mut child) = finished.child {
                        crate::kill_process_group(child.id());
                        let _ = child.kill();
                        let _ = child.wait();
                    }
                }
            }
            let _ = message_window.emit(EXIT_EVENT, DapExitEvent { session, reason });
        });
        Ok(session)
    }

    #[tauri::command]
    pub async fn dap_start(
        window: WebviewWindow,
        app: tauri::AppHandle,
        root: Option<String>,
        adapter: Option<String>,
    ) -> Result<DapStartInfo, String> {
        let app_handle = app.clone();
        let kind = adapter.unwrap_or_else(|| "python".to_string());
        tauri::async_runtime::spawn_blocking(move || {
            let port = reserve_local_port()?;
            let (mut command, label): (Command, &str) = match kind.as_str() {
                "node" => {
                    let (node, entry) = dap_node_and_entry(&app_handle, root.as_deref())?;
                    let mut command = Command::new(&node);
                    // dapDebugServer takes a positional port (and host).
                    command.args([
                        entry.to_string_lossy().into_owned(),
                        port.to_string(),
                        "127.0.0.1".to_string(),
                    ]);
                    (command, "js-debug")
                }
                "python" => {
                    let (python, managed_dir) = dap_python_and_env(&app_handle)?;
                    let mut command = Command::new(&python);
                    command.args([
                        "-m",
                        "debugpy.adapter",
                        "--host",
                        "127.0.0.1",
                        "--port",
                        &port.to_string(),
                    ]);
                    if let Some(dir) = &managed_dir {
                        let existing = std::env::var("PYTHONPATH").unwrap_or_default();
                        let value = if existing.is_empty() {
                            dir.to_string_lossy().into_owned()
                        } else {
                            format!("{}:{}", dir.display(), existing)
                        };
                        command.env("PYTHONPATH", value);
                    }
                    (command, "debugpy")
                }
                other => return Err(format!("unknown debug adapter '{other}'")),
            };
            command
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            if let Some(root) = root.as_deref().map(Path::new).filter(|path| path.is_dir()) {
                command.current_dir(root);
            }
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                command.creation_flags(0x0800_0000);
            }
            #[cfg(unix)]
            {
                use std::os::unix::process::CommandExt;
                command.process_group(0);
            }
            let mut child = command
                .spawn()
                .map_err(|error| format!("could not start {label} adapter: {error}"))?;
            let stream = connect_with_deadline(&mut child, port, label)?;
            let session = register_session(&window, Some(child), stream)?;
            Ok(DapStartInfo { session, port })
        })
        .await
        .map_err(|error| format!("debugger start task failed: {error}"))?
    }

    /// Opens an additional connection to an already-running adapter.
    /// js-debug's launch flow asks the client (via `startDebugging`) to
    /// open a child session against the same adapter port.
    #[tauri::command]
    pub async fn dap_connect(
        window: WebviewWindow,
        port: u16,
    ) -> Result<u64, String> {
        tauri::async_runtime::spawn_blocking(move || {
            let stream = TcpStream::connect(("127.0.0.1", port))
                .map_err(|error| format!("could not connect to the running debug adapter: {error}"))?;
            register_session(&window, None, stream)
        })
        .await
        .map_err(|error| format!("debugger connect task failed: {error}"))?
    }

    #[tauri::command]
    pub fn dap_send(session: u64, message: serde_json::Value) -> Result<(), String> {
        let mut map = sessions()
            .lock()
            .map_err(|_| "debugger state lock failed".to_string())?;
        let active = map
            .get_mut(&session)
            .ok_or_else(|| "debug session is no longer running".to_string())?;
        write_message(&mut active.writer, &message)
            .map_err(|error| format!("could not send to debug adapter: {error}"))
    }

    #[tauri::command]
    pub fn dap_stop(session: u64) -> Result<(), String> {
        let mut map = sessions()
            .lock()
            .map_err(|_| "debugger state lock failed".to_string())?;
        if let Some(mut finished) = map.remove(&session) {
            let _ = finished.writer.shutdown(std::net::Shutdown::Both);
            if let Some(mut child) = finished.child {
                crate::kill_process_group(child.id());
                let _ = child.kill();
                let _ = child.wait();
            }
        }
        Ok(())
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::io::Cursor;

        #[test]
        fn dap_framing_round_trips() {
            let mut buffer = Vec::new();
            let message = serde_json::json!({"seq": 1, "type": "request", "command": "initialize"});
            write_message(&mut buffer, &message).unwrap();
            let mut reader = BufReader::new(Cursor::new(buffer));
            let decoded = read_message(&mut reader).unwrap().expect("one message");
            assert_eq!(decoded, message);
            // Trailing garbage without framing must error, not hang.
            let mut bad = Cursor::new(b"X-Test: 1\r\n\r\n{}".to_vec());
            assert!(read_message(&mut bad).is_err());
        }

        #[test]
        fn reserve_local_port_returns_ephemeral_port() {
            let port = reserve_local_port().expect("port");
            assert!(port > 0);
        }

        #[test]
        fn safe_extract_path_rejects_escapes() {
            let base = Path::new("/tmp/talos-jsdebug");
            assert_eq!(
                safe_extract_path(base, Path::new("js-debug/src/dapDebugServer.js")),
                Some(base.join("js-debug/src/dapDebugServer.js"))
            );
            assert!(safe_extract_path(base, Path::new("../evil.js")).is_none());
            assert!(safe_extract_path(base, Path::new("js-debug/../../evil.js")).is_none());
            assert!(safe_extract_path(base, Path::new("/etc/passwd")).is_none());
        }
    }

}

#[cfg(target_os = "android")]
mod android {
    use tauri::WebviewWindow;

    #[tauri::command]
    pub async fn dap_start(
        _window: WebviewWindow,
        _app: tauri::AppHandle,
        _root: Option<String>,
        _adapter: Option<String>,
    ) -> Result<super::DapStartInfo, String> {
        Err("The debugger is not available in the Android build.".into())
    }

    #[tauri::command]
    pub async fn dap_connect(_window: WebviewWindow, _port: u16) -> Result<u64, String> {
        Err("The debugger is not available in the Android build.".into())
    }

    #[tauri::command]
    pub fn dap_send(_session: u64, _message: serde_json::Value) -> Result<(), String> {
        Err("The debugger is not available in the Android build.".into())
    }

    #[tauri::command]
    pub fn dap_stop(_session: u64) -> Result<(), String> {
        Err("The debugger is not available in the Android build.".into())
    }
}

#[cfg(not(target_os = "android"))]
pub use desktop::*;
#[cfg(target_os = "android")]
pub use android::*;
