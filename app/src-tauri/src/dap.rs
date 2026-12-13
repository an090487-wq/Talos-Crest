//! Debug Adapter Protocol transport for the Python debugger.
//!
//! Talos owns the debugpy adapter process; the webview implements DAP
//! semantics (initialize/launch/breakpoints/stack/variables) in
//! `app/src/debug.ts`. This module only spawns the adapter, frames
//! messages over its TCP socket, forwards them, and cleans up.
//!
//! debugpy is resolved like other managed servers: a system install
//! (importable by the system python3) wins; otherwise Talos installs
//! it once into its data directory with pip.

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
        child: Child,
        writer: TcpStream,
    }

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

    fn reserve_local_port() -> Result<u16, String> {
        let listener = std::net::TcpListener::bind("127.0.0.1:0")
            .map_err(|error| format!("could not reserve a local port for the debugger: {error}"))?;
        listener
            .local_addr()
            .map(|addr| addr.port())
            .map_err(|error| format!("could not read local port: {error}"))
    }

    #[tauri::command]
    pub async fn dap_start(
        window: WebviewWindow,
        app: tauri::AppHandle,
        root: Option<String>,
    ) -> Result<u64, String> {
        let app_handle = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let (python, managed_dir) = dap_python_and_env(&app_handle)?;
            let port = reserve_local_port()?;
            let mut command = Command::new(&python);
            command
                .args([
                    "-m",
                    "debugpy.adapter",
                    "--host",
                    "127.0.0.1",
                    "--port",
                    &port.to_string(),
                ])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            if let Some(dir) = &managed_dir {
                let existing = std::env::var("PYTHONPATH").unwrap_or_default();
                let value = if existing.is_empty() {
                    dir.to_string_lossy().into_owned()
                } else {
                    format!("{}:{}", dir.display(), existing)
                };
                command.env("PYTHONPATH", value);
            }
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
                .map_err(|error| format!("could not start debugpy adapter: {error}"))?;

            let deadline = std::time::Instant::now() + Duration::from_secs(15);
            let stream = loop {
                if let Ok(Some(_)) = child.try_wait() {
                    return Err(
                        "debugpy adapter exited during startup. Run `python3 -m debugpy.adapter --help` in a terminal to check the install."
                            .to_string(),
                    );
                }
                match TcpStream::connect(("127.0.0.1", port)) {
                    Ok(stream) => break stream,
                    Err(_) => {
                        if std::time::Instant::now() > deadline {
                            let _ = child.kill();
                            return Err("debugpy adapter did not start listening in time.".to_string());
                        }
                        std::thread::sleep(Duration::from_millis(150));
                    }
                }
            };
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
                    if let Some(mut finished) = map.remove(&session) {
                        crate::kill_process_group(finished.child.id());
                        let _ = finished.child.kill();
                        let _ = finished.child.wait();
                    }
                }
                let _ = message_window.emit(EXIT_EVENT, DapExitEvent { session, reason });
            });
            Ok(session)
        })
        .await
        .map_err(|error| format!("debugger start task failed: {error}"))?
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
            crate::kill_process_group(finished.child.id());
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
    }

}

#[cfg(target_os = "android")]
mod android {
    use tauri::WebviewWindow;

    #[tauri::command]
    pub fn dap_start(
        _window: WebviewWindow,
        _app: tauri::AppHandle,
        _root: Option<String>,
    ) -> Result<u64, String> {
        Err("The Python debugger is not available in the Android build.".into())
    }

    #[tauri::command]
    pub fn dap_send(_session: u64, _message: serde_json::Value) -> Result<(), String> {
        Err("The Python debugger is not available in the Android build.".into())
    }

    #[tauri::command]
    pub fn dap_stop(_session: u64) -> Result<(), String> {
        Err("The Python debugger is not available in the Android build.".into())
    }
}

#[cfg(not(target_os = "android"))]
pub use desktop::*;
#[cfg(target_os = "android")]
pub use android::*;
