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
        /// True only when the executable can actually be found (PATH or a
        /// Talos-managed install under the app data directory).
        pub available: bool,
        /// Extra environment for managed installs (e.g. PYTHONPATH).
        pub env: Vec<(String, String)>,
        /// `tsserver.js` path for managed TypeScript installs, passed to
        /// the server as `initializationOptions.tsserver.path`.
        pub tsserver_path: Option<String>,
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

    fn managed_lsp_dir(app: &tauri::AppHandle, language_id: &str) -> Result<PathBuf, String> {
        app.path()
            .app_data_dir()
            .map(|dir| dir.join("lsps").join(language_id))
            .map_err(|error| format!("could not locate Talos data directory: {error}"))
    }

    /// Platform configuration directory shipped in the JDT-LS tarball.
    pub(crate) fn jdtls_config_dir_name() -> &'static str {
        #[cfg(target_os = "macos")]
        {
            "config_mac"
        }
        #[cfg(target_os = "windows")]
        {
            "config_win"
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            "config_linux"
        }
    }

    /// Finds the Equinox launcher jar inside a JDT-LS install's
    /// `plugins/` directory (versioned file name; newest wins).
    pub(crate) fn equinox_launcher_jar(dir: &Path) -> Option<PathBuf> {
        let plugins = dir.join("plugins");
        let mut candidates: Vec<PathBuf> = std::fs::read_dir(&plugins)
            .ok()?
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| {
                path.file_name()
                    .and_then(|name| name.to_str())
                    .map(|name| name.starts_with("org.eclipse.equinox.launcher_") && name.ends_with(".jar"))
                    .unwrap_or(false)
            })
            .collect();
        candidates.sort();
        candidates.pop()
    }

    /// JVM/Equinox arguments for the managed JDT-LS launch. Mirrors the
    /// upstream `bin/jdtls.py` launcher (verified against the pinned
    /// milestone) so behaviour matches Eclipse's own script.
    pub(crate) fn jdtls_args(jar: &Path, config_dir: &Path, data_dir: &Path) -> Vec<String> {
        let mut args: Vec<String> = [
            "-Declipse.application=org.eclipse.jdt.ls.core.id1",
            "-Dosgi.bundles.defaultStartLevel=4",
            "-Declipse.product=org.eclipse.jdt.ls.core.product",
            "-Dosgi.checkConfiguration=true",
            "-Xms1G",
            "--add-modules=ALL-SYSTEM",
        ]
        .iter()
        .map(|arg| arg.to_string())
        .collect();
        args.push(format!(
            "-Dosgi.sharedConfiguration.area={}",
            config_dir.display()
        ));
        args.push("-Dosgi.sharedConfiguration.area.readOnly=true".to_string());
        args.push("-Dosgi.configuration.cascaded=true".to_string());
        args.push("--add-opens".to_string());
        args.push("java.base/java.util=ALL-UNNAMED".to_string());
        args.push("--add-opens".to_string());
        args.push("java.base/java.lang=ALL-UNNAMED".to_string());
        args.push("-jar".to_string());
        args.push(jar.to_string_lossy().into_owned());
        args.push("-data".to_string());
        args.push(data_dir.to_string_lossy().into_owned());
        args
    }

    /// Parses the major version out of `java -version` output
    /// (`openjdk version "21.0.13" ...` -> 21; legacy 1.8 -> 8).
    pub(crate) fn parse_java_major_version(output: &str) -> Option<u32> {
        let marker = output.find("version \"")?;
        let rest = &output[marker + "version \"".len()..];
        let version = rest.split('"').next()?;
        let mut parts = version.split('.');
        let first: u32 = parts.next()?.parse().ok()?;
        if first == 1 {
            parts.next()?.parse().ok()
        } else {
            Some(first)
        }
    }

    fn java_major_version(java: &Path) -> Option<u32> {
        let mut probe = std::process::Command::new(java);
        probe.arg("-version");
        let out = crate::run_captured_bounded(probe, std::time::Duration::from_secs(15)).ok()?;
        parse_java_major_version(&format!("{}{}", out.stdout, out.stderr))
    }

    /// Resolves a Talos-managed server install under `dir`, if present.
    /// Pure path logic (tool paths injected) so it is unit-testable.
    pub(crate) fn managed_entry_for(
        dir: &Path,
        language_id: &str,
        node: Option<&Path>,
        python: Option<&Path>,
        java: Option<&Path>,
    ) -> Option<(PathBuf, Vec<String>, Vec<(String, String)>, Option<String>)> {
        match language_id {
            "typescript" | "javascript" => {
                let node = node?;
                let entry = dir
                    .join("node_modules")
                    .join("typescript-language-server")
                    .join("lib")
                    .join("cli.mjs");
                let tsserver = dir
                    .join("node_modules")
                    .join("typescript")
                    .join("lib")
                    .join("tsserver.js");
                if entry.is_file() && tsserver.is_file() {
                    Some((
                        node.to_path_buf(),
                        vec![entry.to_string_lossy().into_owned(), "--stdio".to_string()],
                        Vec::new(),
                        Some(tsserver.to_string_lossy().into_owned()),
                    ))
                } else {
                    None
                }
            }
            "python" => {
                let python = python?;
                if dir.join("pylsp").is_dir() || dir.join("bin").join("pylsp").is_file() {
                    let existing = std::env::var("PYTHONPATH").unwrap_or_default();
                    let value = if existing.is_empty() {
                        dir.to_string_lossy().into_owned()
                    } else {
                        format!("{}:{}", dir.display(), existing)
                    };
                    Some((
                        python.to_path_buf(),
                        vec!["-m".to_string(), "pylsp".to_string()],
                        vec![("PYTHONPATH".to_string(), value)],
                        None,
                    ))
                } else {
                    None
                }
            }
            "java" => {
                let java = java?;
                let jar = equinox_launcher_jar(dir)?;
                let config_dir = dir.join(jdtls_config_dir_name());
                if !config_dir.is_dir() {
                    return None;
                }
                let data_dir = dir.join("workspace");
                Some((
                    java.to_path_buf(),
                    jdtls_args(&jar, &config_dir, &data_dir),
                    Vec::new(),
                    None,
                ))
            }
            _ => None,
        }
    }

    /// Locates a classic `tsserver.js` sitting next to a system
    /// typescript-language-server install (global npm layouts).
    pub(crate) fn sibling_tsserver_path(program: &Path) -> Option<String> {
        let bin_dir = program.parent()?;
        [
            bin_dir.join("..").join("lib").join("node_modules").join("typescript").join("lib").join("tsserver.js"),
            bin_dir.join("..").join("node_modules").join("typescript").join("lib").join("tsserver.js"),
            bin_dir.join("node_modules").join("typescript").join("lib").join("tsserver.js"),
        ]
        .into_iter()
        .find(|candidate| candidate.is_file())
        .map(|candidate| candidate.to_string_lossy().into_owned())
    }

    fn managed_server_entry(
        app: &tauri::AppHandle,
        language: &talos_core::language::Language,
    ) -> Option<(PathBuf, Vec<String>, Vec<(String, String)>, Option<String>)> {
        let dir = managed_lsp_dir(app, &language.id).ok()?;
        let node = crate::find_on_path("node").or_else(|| crate::find_on_path("node.exe"));
        let python = crate::find_on_path("python3").or_else(|| crate::find_on_path("python"));
        let java = crate::find_on_path("java").or_else(|| crate::find_on_path("java.exe"));
        let entry =
            managed_entry_for(&dir, &language.id, node.as_deref(), python.as_deref(), java.as_deref());
        if entry.is_some() && language.id == "java" {
            // JDT-LS keeps its workspace state under the -data directory;
            // Equinox expects it to exist (or creates it unreliably).
            let _ = std::fs::create_dir_all(dir.join("workspace"));
        }
        entry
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
        if let Some(program) = server_program(&config.command) {
            return Some(LspServerInfo {
                language_id: language.id.clone(),
                language_name: language.name.clone(),
                command: config.command.clone(),
                args: config.args.clone(),
                available: true,
                env: Vec::new(),
                tsserver_path: sibling_tsserver_path(&program),
            });
        }
        if let Some((program, args, env, tsserver_path)) = managed_server_entry(&app, &language) {
            return Some(LspServerInfo {
                language_id: language.id.clone(),
                language_name: language.name.clone(),
                command: program.to_string_lossy().into_owned(),
                args,
                available: true,
                env,
                tsserver_path,
            });
        }
        Some(LspServerInfo {
            language_id: language.id.clone(),
            language_name: language.name.clone(),
            command: config.command.clone(),
            args: config.args.clone(),
            available: false,
            env: Vec::new(),
            tsserver_path: None,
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
        let (program, args, envs, _) = match server_program(&config.command) {
            Some(program) => (program, config.args.clone(), Vec::new(), None),
            None => managed_server_entry(&app, &language).ok_or_else(|| {
                format!(
                    "{} language server '{}' is not installed on this machine.",
                    language.name, config.command
                )
            })?,
        };

        let mut command = Command::new(&program);
        command
            .args(&args)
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

        // Managed-install environment (e.g. pylsp PYTHONPATH) is applied
        // last so AppImage mount cleanup above cannot strip it.
        for (key, value) in &envs {
            command.env(key, value);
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

    fn run_lsp_install(command: Command, label: &str) -> Result<(), String> {
        let out = crate::run_captured_bounded(command, std::time::Duration::from_secs(300))
            .map_err(|error| format!("could not run {label} installer: {error}"))?;
        if out.code == 0 {
            return Ok(());
        }
        let mut detail = out.stderr;
        if detail.trim().is_empty() {
            detail = out.stdout;
        }
        let tail: String = detail.chars().rev().take(600).collect::<String>().chars().rev().collect();
        Err(format!("{label} install failed: {tail}"))
    }

    fn npm_cli_js(node: &Path) -> Option<PathBuf> {
        let bin_dir = node.parent()?;
        [
            bin_dir.join("..").join("lib").join("node_modules").join("npm").join("bin").join("npm-cli.js"),
            bin_dir.join("..").join("node_modules").join("npm").join("bin").join("npm-cli.js"),
        ]
        .into_iter()
        .find(|candidate| candidate.is_file())
    }

    /// Pinned JDT-LS milestone for managed installs. 1.54.0 is verified
    /// against Java 21 (upstream requires >= 21); newer milestones
    /// (1.64+) require Java 25, so the pin only moves deliberately.
    const JDTLS_DOWNLOAD_URL: &str = "https://download.eclipse.org/jdtls/milestones/1.54.0/jdt-language-server-1.54.0-202511261751.tar.gz";
    const JDTLS_MAX_DOWNLOAD_BYTES: usize = 256 * 1024 * 1024;

    fn safe_jdtls_path(base: &Path, entry_path: &Path) -> Option<PathBuf> {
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

    fn install_jdtls(dir: &Path) -> Result<(), String> {
        let bytes = tauri::async_runtime::block_on(async {
            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(600))
                .build()
                .map_err(|error| format!("could not build HTTP client: {error}"))?;
            let response = client
                .get(JDTLS_DOWNLOAD_URL)
                .send()
                .await
                .map_err(|error| format!("JDT-LS download failed: {error}"))?;
            if !response.status().is_success() {
                return Err(format!("JDT-LS download failed with HTTP {}", response.status()));
            }
            let bytes = response
                .bytes()
                .await
                .map_err(|error| format!("JDT-LS download failed: {error}"))?;
            Ok::<_, String>(bytes)
        })?;
        if bytes.len() > JDTLS_MAX_DOWNLOAD_BYTES {
            return Err("JDT-LS download exceeded the size limit".to_string());
        }
        let reader = std::io::Cursor::new(bytes);
        let gz = flate2::read::GzDecoder::new(reader);
        let mut archive = tar::Archive::new(gz);
        let mut extracted = 0usize;
        for entry in archive
            .entries()
            .map_err(|error| format!("could not read JDT-LS archive: {error}"))?
        {
            let mut entry =
                entry.map_err(|error| format!("could not read JDT-LS archive entry: {error}"))?;
            let rel = entry
                .path()
                .map_err(|error| format!("bad path in JDT-LS archive: {error}"))?
                .into_owned();
            let dest = safe_jdtls_path(dir, &rel)
                .ok_or_else(|| "JDT-LS archive contains an unsafe path".to_string())?;
            if entry.header().entry_type().is_file() {
                if let Some(parent) = dest.parent() {
                    std::fs::create_dir_all(parent)
                        .map_err(|error| format!("could not create JDT-LS directory: {error}"))?;
                }
                entry
                    .unpack(&dest)
                    .map_err(|error| format!("could not extract JDT-LS: {error}"))?;
                extracted += 1;
            }
        }
        if extracted == 0 {
            return Err("JDT-LS archive contained no files".to_string());
        }
        Ok(())
    }

    fn lsp_ensure_server_sync(
        app: &tauri::AppHandle,
        language_id: &str,
    ) -> Result<LspServerInfo, String> {
        let resources = app.path().resource_dir().ok();
        let language =
            crate::resolve_language_for_source(resources.as_deref(), Some(language_id), None)?;
        let config = language.lsp.clone().ok_or_else(|| {
            format!(
                "{} has no language server configured; only Talos local checks are available.",
                language.name
            )
        })?;
        let info = |command: String,
                    args: Vec<String>,
                    env: Vec<(String, String)>,
                    tsserver_path: Option<String>,
                    available: bool| {
            LspServerInfo {
                language_id: language.id.clone(),
                language_name: language.name.clone(),
                command,
                args,
                available,
                env,
                tsserver_path,
            }
        };
        if server_program(&config.command).is_some() {
            return Ok(info(config.command.clone(), config.args.clone(), Vec::new(), None, true));
        }
        if let Some((program, args, env, tsserver_path)) = managed_server_entry(app, &language) {
            return Ok(info(program.to_string_lossy().into_owned(), args, env, tsserver_path, true));
        }
        let dir = managed_lsp_dir(app, &language.id)?;
        std::fs::create_dir_all(&dir)
            .map_err(|error| format!("could not create language server directory: {error}"))?;
        match language.id.as_str() {
            "typescript" | "javascript" => {
                let node = crate::find_on_path("node").ok_or_else(|| {
                    "Node.js was not found on PATH. Install Node.js, then reopen this file.".to_string()
                })?;
                let mut command = match npm_cli_js(&node) {
                    Some(cli) => {
                        let mut command = Command::new(&node);
                        command.arg(cli);
                        command
                    }
                    None => {
                        let npm = crate::find_on_path("npm")
                            .or_else(|| crate::find_on_path("npm.cmd"))
                            .ok_or_else(|| {
                                "npm was not found on PATH. Install Node.js, then reopen this file."
                                    .to_string()
                            })?;
                        Command::new(npm)
                    }
                };
                command.args([
                    "install",
                    "--prefix",
                    &dir.to_string_lossy(),
                    "--no-audit",
                    "--no-fund",
                    "typescript-language-server",
                    // Pinned to classic TypeScript: v7 is the native port
                    // without lib/tsserver.js, which the server drives.
                    "typescript@5",
                ]);
                run_lsp_install(command, "npm")?;
            }
            "python" => {
                let python = crate::find_on_path("python3")
                    .or_else(|| crate::find_on_path("python"))
                    .ok_or_else(|| {
                        "Python 3 was not found on PATH. Install Python, then reopen this file."
                            .to_string()
                    })?;
                let mut command = Command::new(python);
                command.args([
                    "-m",
                    "pip",
                    "install",
                    "--target",
                    &dir.to_string_lossy(),
                    "--disable-pip-version-check",
                    "python-lsp-server",
                ]);
                run_lsp_install(command, "pip")?;
            }
            "java" => {
                let java = crate::find_on_path("java")
                    .or_else(|| crate::find_on_path("java.exe"))
                    .ok_or_else(|| {
                        "Java was not found on PATH. Install a JDK 21 or newer, then reopen this file."
                            .to_string()
                    })?;
                if let Some(major) = java_major_version(&java) {
                    if major < 21 {
                        return Err(format!(
                            "The managed Java language server needs Java 21 or newer; found Java {major}. Install a newer JDK, then reopen this file."
                        ));
                    }
                }
                install_jdtls(&dir)?;
                let _ = std::fs::create_dir_all(dir.join("workspace"));
            }
            _ => {
                return Err(format!(
                    "Automatic installation is not available for the {} language server yet. Install '{}' manually, then reopen this file.",
                    language.name, config.command
                ))
            }
        }
        match managed_server_entry(app, &language) {
            Some((program, args, env, tsserver_path)) => {
                Ok(info(program.to_string_lossy().into_owned(), args, env, tsserver_path, true))
            }
            None => Err(format!(
                "{} language server installed but its entry point was not found under {}.",
                language.name,
                dir.display()
            )),
        }
    }

    /// Installs a supported language server into Talos's data directory
    /// (once) when none is on PATH, so language intelligence works out of
    /// the box. System installs always win over managed ones.
    #[tauri::command]
    pub async fn lsp_ensure_server(
        app: tauri::AppHandle,
        language_id: String,
    ) -> Result<LspServerInfo, String> {
        tauri::async_runtime::spawn_blocking(move || lsp_ensure_server_sync(&app, &language_id))
            .await
            .map_err(|error| format!("language server install task failed: {error}"))?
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
        fn managed_entry_resolution_covers_ts_python_and_missing() {
            let unique = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let dir = std::env::temp_dir().join(format!("talos-managed-lsp-{unique}"));
            let node = PathBuf::from("/usr/bin/node");
            let python = PathBuf::from("/usr/bin/python3");

            // Nothing installed yet.
            assert!(managed_entry_for(&dir, "typescript", Some(&node), None, None).is_none());
            assert!(managed_entry_for(&dir, "python", None, Some(&python), None).is_none());
            assert!(managed_entry_for(&dir, "rust", Some(&node), Some(&python), None).is_none());

            // TypeScript entry appears after install (cli.mjs alone is not
            // enough: classic tsserver.js must also be present).
            let entry = dir
                .join("node_modules")
                .join("typescript-language-server")
                .join("lib")
                .join("cli.mjs");
            std::fs::create_dir_all(entry.parent().unwrap()).unwrap();
            std::fs::write(&entry, "").unwrap();
            assert!(
                managed_entry_for(&dir, "javascript", Some(&node), None, None).is_none(),
                "cli.mjs without tsserver.js must not resolve"
            );
            let tsserver = dir
                .join("node_modules")
                .join("typescript")
                .join("lib")
                .join("tsserver.js");
            std::fs::create_dir_all(tsserver.parent().unwrap()).unwrap();
            std::fs::write(&tsserver, "").unwrap();
            let resolved = managed_entry_for(&dir, "javascript", Some(&node), None, None).expect("ts entry");
            assert_eq!(resolved.0, node);
            assert_eq!(resolved.1[0], entry.to_string_lossy());
            assert_eq!(resolved.1[1], "--stdio");
            assert_eq!(resolved.3.as_deref(), Some(tsserver.to_string_lossy().as_ref()));

            // Python entry via package directory + PYTHONPATH env.
            std::fs::create_dir_all(dir.join("pylsp")).unwrap();
            let resolved = managed_entry_for(&dir, "python", None, Some(&python), None).expect("py entry");
            assert_eq!(resolved.0, python);
            assert_eq!(resolved.1, vec!["-m".to_string(), "pylsp".to_string()]);
            assert!(resolved.2[0].1.starts_with(&dir.to_string_lossy().into_owned()));

            let _ = std::fs::remove_dir_all(&dir);
        }

        #[test]
        fn managed_java_entry_requires_launcher_and_config() {
            let unique = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let dir = std::env::temp_dir().join(format!("talos-managed-java-{unique}"));
            let java = PathBuf::from("/usr/bin/java");
            assert!(managed_entry_for(&dir, "java", None, None, Some(&java)).is_none());

            let plugins = dir.join("plugins");
            std::fs::create_dir_all(&plugins).unwrap();
            std::fs::write(plugins.join("org.eclipse.equinox.launcher_1.7.100.jar"), "").unwrap();
            // Jar alone is not enough: the platform config dir must exist.
            assert!(managed_entry_for(&dir, "java", None, None, Some(&java)).is_none());

            std::fs::create_dir_all(dir.join(jdtls_config_dir_name())).unwrap();
            let resolved = managed_entry_for(&dir, "java", None, None, Some(&java)).expect("java entry");
            assert_eq!(resolved.0, java);
            assert!(resolved.1.iter().any(|a| a == "-jar"));
            assert!(resolved.1.iter().any(|a| a.ends_with("org.eclipse.equinox.launcher_1.7.100.jar")));
            assert!(resolved.1.iter().any(|a| a == "-data"));
            assert!(resolved.1.iter().any(|a| a.contains("workspace")));

            assert_eq!(parse_java_major_version("openjdk version \"21.0.13\" 2026-10-20"), Some(21));
            assert_eq!(parse_java_major_version("java version \"1.8.0_392\""), Some(8));
            assert_eq!(parse_java_major_version("no version here"), None);

            let _ = std::fs::remove_dir_all(&dir);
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
        pub env: Vec<(String, String)>,
        pub tsserver_path: Option<String>,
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
    pub fn lsp_ensure_server(
        _app: tauri::AppHandle,
        _language_id: String,
    ) -> Result<LspServerInfo, String> {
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
