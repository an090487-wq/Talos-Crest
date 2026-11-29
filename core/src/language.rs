//! Language registry: loads one JSON config per language.

use serde::Deserialize;
use std::{
    fs, io,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Debug, Clone, Deserialize)]
pub struct LspConfig {
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Language {
    pub id: String,
    pub name: String,
    pub extensions: Vec<String>,
    #[serde(default)]
    pub lsp: Option<LspConfig>,
    #[serde(default)]
    pub run: Option<String>,
    #[serde(default)]
    pub build: Option<String>,
    /// Folders owned by this language (used later for disk-size reporting).
    #[serde(default)]
    pub paths: Vec<String>,
}

fn quote_path(path: &str, windows: bool) -> String {
    if windows {
        format!("\"{}\"", path.replace('"', "\"\""))
    } else {
        format!("'{}'", path.replace('\'', "'\\''"))
    }
}

fn safe_stem(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() { ch } else { '_' })
        .take(24)
        .collect();
    if cleaned.is_empty() {
        "main".to_string()
    } else {
        cleaned
    }
}

impl Language {
    /// Builds the shell command to run `file`, replacing `{file}` with a quoted
    /// path and `{output}` with a unique temporary executable path.
    pub fn run_command(&self, file: &Path) -> Option<String> {
        self.render_command(file, &self.temporary_output_path(file), cfg!(windows))
    }

    fn temporary_output_path(&self, file: &Path) -> PathBuf {
        let language = safe_stem(&self.id);
        let source = safe_stem(&file.file_stem().unwrap_or_default().to_string_lossy());
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        let name = format!(
            "talos_{}_{}_{}_{}{}",
            language,
            source,
            std::process::id(),
            nonce,
            std::env::consts::EXE_SUFFIX
        );
        std::env::temp_dir().join(name)
    }

    fn render_command(&self, file: &Path, output: &Path, windows: bool) -> Option<String> {
        let template = self.run.as_ref()?;
        let quoted_file = quote_path(&file.to_string_lossy(), windows);
        let quoted_output = quote_path(&output.to_string_lossy(), windows);
        Some(
            template
                .replace("{file}", &quoted_file)
                .replace("{output}", &quoted_output),
        )
    }
}

#[derive(Debug, Default)]
pub struct Registry {
    languages: Vec<Language>,
}

impl Registry {
    /// Loads every `*.json` file in `dir` as a language config.
    pub fn load_dir(dir: &Path) -> io::Result<Self> {
        let mut languages = Vec::new();
        for entry in fs::read_dir(dir)? {
            let path = entry?.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            let text = fs::read_to_string(&path)?;
            let lang: Language = serde_json::from_str(&text).map_err(|e| {
                io::Error::new(
                    io::ErrorKind::InvalidData,
                    format!("{}: {}", path.display(), e),
                )
            })?;
            languages.push(lang);
        }
        languages.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(Self { languages })
    }

    pub fn all(&self) -> &[Language] {
        &self.languages
    }

    pub fn by_id(&self, id: &str) -> Option<&Language> {
        self.languages.iter().find(|l| l.id == id)
    }

    /// Finds a language from a file's extension.
    pub fn detect(&self, file: &Path) -> Option<&Language> {
        let ext = file.extension()?.to_str()?;
        let dotted = format!(".{ext}");
        self.languages
            .iter()
            .find(|l| l.extensions.iter().any(|e| e.eq_ignore_ascii_case(&dotted)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn sample() -> Registry {
        let lang = Language {
            id: "python".into(),
            name: "Python".into(),
            extensions: vec![".py".into()],
            lsp: None,
            run: Some("python3 {file}".into()),
            build: None,
            paths: vec![],
        };
        Registry {
            languages: vec![lang],
        }
    }

    #[test]
    fn detects_by_extension() {
        let r = sample();
        assert_eq!(
            r.detect(&PathBuf::from("a/b/main.PY")).unwrap().id,
            "python"
        );
        assert!(r.detect(&PathBuf::from("notes.txt")).is_none());
    }

    #[test]
    fn quotes_file_in_run_command() {
        let r = sample();
        let cmd = r
            .by_id("python")
            .unwrap()
            .run_command(&PathBuf::from("my file.py"))
            .unwrap();
        assert_eq!(cmd, "python3 'my file.py'");
    }

    #[test]
    fn command_templates_expand_output_with_platform_quotes() {
        let lang = Language {
            id: "cpp".into(),
            name: "C++".into(),
            extensions: vec![".cpp".into()],
            lsp: None,
            run: Some("g++ {file} -o {output} && {output}".into()),
            build: None,
            paths: vec![],
        };
        let unix = lang
            .render_command(
                &PathBuf::from("/tmp/my file.cpp"),
                &PathBuf::from("/tmp/talos out"),
                false,
            )
            .unwrap();
        assert_eq!(
            unix,
            "g++ '/tmp/my file.cpp' -o '/tmp/talos out' && '/tmp/talos out'"
        );

        let windows = lang
            .render_command(
                &PathBuf::from(r"C:\my file.cpp"),
                &PathBuf::from(r"C:\talos out.exe"),
                true,
            )
            .unwrap();
        assert_eq!(
            windows,
            r#"g++ "C:\my file.cpp" -o "C:\talos out.exe" && "C:\talos out.exe""#
        );
    }

    #[test]
    fn bundled_languages_cover_all_desktop_runners() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../languages");
        let registry = Registry::load_dir(&dir).unwrap();
        for id in [
            "c",
            "cpp",
            "rust",
            "go",
            "java",
            "python",
            "javascript",
            "bash",
            "php",
            "ruby",
        ] {
            let lang = registry.by_id(id).unwrap_or_else(|| panic!("missing {id}"));
            assert!(lang.run.as_ref().is_some_and(|run| !run.is_empty()));
        }
        for id in ["c", "cpp", "rust"] {
            let run = registry.by_id(id).unwrap().run.as_deref().unwrap();
            assert!(run.contains("{output}"), "{id} must use a temp output");
        }
    }
}
