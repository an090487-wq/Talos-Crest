// Standalone Windows launcher. WebView2Loader.dll is a static import of the
// Tauri executable, so Windows resolves it before any Rust code in that
// executable runs. This tiny launcher has no WebView2 import: it unpacks the
// real app and its loader to a user-writable cache, then starts it there.
#![windows_subsystem = "windows"]

use std::{
    env,
    ffi::OsStr,
    fs,
    io,
    path::{Path, PathBuf},
    process::Command,
};

const CORE_EXE: &[u8] = include_bytes!(env!("TALOS_CORE_EXE"));
const LOADER_DLL: &[u8] = include_bytes!(env!("TALOS_LOADER_DLL"));
const CORE_NAME: &str = "TalosCrest.Core.exe";
const LOADER_NAME: &str = "WebView2Loader.dll";

fn hash_bytes(parts: &[&[u8]]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;
    for part in parts {
        for byte in *part {
            hash ^= *byte as u64;
            hash = hash.wrapping_mul(0x0100_0000_01b3);
        }
    }
    hash
}

fn cache_root() -> PathBuf {
    let base = env::var_os("LOCALAPPDATA")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(env::temp_dir);
    base.join("TalosCrest")
}

fn write_if_changed(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let expected = Some(bytes.len() as u64);
    if fs::metadata(path).ok().map(|metadata| metadata.len()) == expected {
        return Ok(());
    }
    let temporary = path.with_extension("unpacking");
    fs::write(&temporary, bytes)?;
    match fs::rename(&temporary, path) {
        Ok(()) => Ok(()),
        Err(error) => {
            let _ = fs::remove_file(&temporary);
            Err(error)
        }
    }
}

fn remove_stale_apps(root: &Path, current: &str) {
    let entries = match fs::read_dir(root) {
        Ok(entries) => entries,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with("app-") && name != current {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

fn error_box(message: &str) {
    use std::os::windows::ffi::OsStrExt;

    fn wide(value: &str) -> Vec<u16> {
        OsStr::new(value)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    extern "system" {
        fn MessageBoxW(hwnd: usize, text: *const u16, caption: *const u16, kind: u32) -> i32;
    }

    let text = wide(message);
    let caption = wide("Talos Crest");
    let _ = unsafe { MessageBoxW(0, text.as_ptr(), caption.as_ptr(), 0x10) };
}

fn fail(message: String) -> ! {
    error_box(&message);
    std::process::exit(1);
}

fn main() {
    let hash = hash_bytes(&[CORE_EXE, LOADER_DLL]);
    let root = cache_root();
    let folder = format!("app-{hash:016x}");
    let app_dir = root.join(&folder);
    if let Err(error) = fs::create_dir_all(&app_dir) {
        fail(format!("Talos could not create its app cache:\n{error}"));
    }
    remove_stale_apps(&root, &folder);

    let core_path = app_dir.join(CORE_NAME);
    let loader_path = app_dir.join(LOADER_NAME);
    if let Err(error) = write_if_changed(&core_path, CORE_EXE)
        .and_then(|_| write_if_changed(&loader_path, LOADER_DLL))
    {
        fail(format!("Talos could not unpack its standalone runtime:\n{error}"));
    }

    let status = Command::new(&core_path)
        .args(env::args_os().skip(1))
        .status()
        .unwrap_or_else(|error| fail(format!("Talos could not start:\n{error}")));
    std::process::exit(status.code().unwrap_or(1));
}
