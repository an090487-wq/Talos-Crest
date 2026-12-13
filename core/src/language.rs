//! Language registry: loads one JSON config per language.

use serde::Deserialize;
use std::{
    collections::HashSet,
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

fn has_control_characters(value: &str) -> bool {
    value.chars().any(|ch| ch == '\0' || ch == '\n' || ch == '\r')
}

impl Language {
    /// Validates an extension/plugin-supplied language definition. A malformed
    /// or hostile config must be ignored rather than disabling every language
    /// or allowing a plugin to steal another language's extensions.
    pub fn validate(&self) -> Result<(), String> {
        if self.id.is_empty()
            || self.id.len() > 64
            || !self
                .id
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
        {
            return Err("id must be 1-64 ASCII letters, digits, '-' or '_'".into());
        }
        if self.name.trim().is_empty() || self.name.len() > 80 || has_control_characters(&self.name) {
            return Err("name must be 1-80 printable characters".into());
        }
        if self.extensions.is_empty() || self.extensions.len() > 32 {
            return Err("extensions must contain 1-32 entries".into());
        }
        let mut local_extensions = HashSet::new();
        for extension in &self.extensions {
            if extension.len() < 2
                || extension.len() > 16
                || !extension.starts_with('.')
                || !extension[1..]
                    .chars()
                    .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '+' | '-' | '_'))
            {
                return Err(format!("invalid extension '{extension}'"));
            }
            if !local_extensions.insert(extension.to_ascii_lowercase()) {
                return Err(format!("duplicate extension '{extension}'"));
            }
        }
        if let Some(lsp) = &self.lsp {
            if lsp.command.trim().is_empty()
                || lsp.command.len() > 4096
                || has_control_characters(&lsp.command)
                || lsp.args.iter().any(|arg| arg.len() > 4096 || has_control_characters(arg))
            {
                return Err("invalid language server command or arguments".into());
            }
        }
        for (kind, template) in [("run", self.run.as_deref()), ("build", self.build.as_deref())] {
            if let Some(template) = template {
                if template.trim().is_empty()
                    || template.len() > 8192
                    || has_control_characters(template)
                    || !template.contains("{file}")
                {
                    return Err(format!("{kind} command must contain {{file}}"));
                }
            }
        }
        if self.paths.iter().any(|path| has_control_characters(path)) {
            return Err("paths must not contain control characters".into());
        }
        Ok(())
    }

    /// Builds the shell command to run `file`, replacing `{file}` with a quoted
    /// path and `{output}` with a unique temporary executable path.
    pub fn run_command(&self, file: &Path) -> Option<String> {
        let template = self.run.as_deref()?;
        Some(self.render_command(template, file, &self.temporary_output_path(file), cfg!(windows)))
    }

    /// Renders the configured build command and the temporary output path it
    /// was given. Callers own that path and may remove compiled artefacts
    /// after the build so the source folder stays clean.
    pub fn build_plan(&self, file: &Path) -> Option<(String, PathBuf)> {
        let template = self.build.as_deref()?;
        let output = self.temporary_output_path(file);
        Some((self.render_command(template, file, &output, cfg!(windows)), output))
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

    fn render_command(&self, template: &str, file: &Path, output: &Path, windows: bool) -> String {
        let quoted_file = quote_path(&file.to_string_lossy(), windows);
        let quoted_output = quote_path(&output.to_string_lossy(), windows);
        template
            .replace("{file}", &quoted_file)
            .replace("{output}", &quoted_output)
    }
}

#[derive(Debug, Default)]
pub struct Registry {
    languages: Vec<Language>,
}

impl Registry {
    /// Loads every valid `*.json` file in `dir` as a language config.
    ///
    /// Configs are extension/plugin data, so one broken or conflicting file
    /// must not wipe out the rest. Invalid JSON, invalid metadata, duplicate
    /// ids, and duplicate extensions are skipped deterministically; the healthy
    /// languages keep working. Missing or unreadable directories still fail so
    /// callers can report a real configuration problem.
    pub fn load_dir(dir: &Path) -> io::Result<Self> {
        let mut paths = Vec::new();
        for entry in fs::read_dir(dir)? {
            let path = entry?.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            paths.push(path);
        }
        paths.sort();

        let mut languages = Vec::new();
        let mut ids = HashSet::new();
        let mut extensions = HashSet::new();
        for path in paths {
            let Ok(text) = fs::read_to_string(&path) else {
                continue;
            };
            let Ok(lang) = serde_json::from_str::<Language>(&text) else {
                continue;
            };
            if lang.validate().is_err() || ids.contains(&lang.id) {
                continue;
            }
            let normalized: Vec<String> = lang
                .extensions
                .iter()
                .map(|extension| extension.to_ascii_lowercase())
                .collect();
            if normalized.iter().any(|extension| extensions.contains(extension)) {
                continue;
            }
            ids.insert(lang.id.clone());
            extensions.extend(normalized);
            languages.push(lang);
        }
        languages.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(Self { languages })
    }

    pub fn all(&self) -> &[Language] {
        &self.languages
    }

    /// Merges `other` into this registry without ever letting it replace a
    /// language that is already here. Existing (bundled) ids and extensions
    /// always win; an extension/plugin directory can only *add* languages.
    /// Invalid or conflicting entries are skipped individually.
    pub fn merge_from(&mut self, other: &Registry) {
        let mut ids: HashSet<String> = self.languages.iter().map(|l| l.id.clone()).collect();
        let mut extensions: HashSet<String> = self
            .languages
            .iter()
            .flat_map(|l| l.extensions.iter().map(|e| e.to_ascii_lowercase()))
            .collect();
        for lang in other.all() {
            if lang.validate().is_err() || ids.contains(&lang.id) {
                continue;
            }
            let normalized: Vec<String> = lang
                .extensions
                .iter()
                .map(|extension| extension.to_ascii_lowercase())
                .collect();
            if normalized.iter().any(|extension| extensions.contains(extension)) {
                continue;
            }
            ids.insert(lang.id.clone());
            extensions.extend(normalized);
            self.languages.push(lang.clone());
        }
        self.languages.sort_by(|a, b| a.id.cmp(&b.id));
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
                "g++ {file} -o {output} && {output}",
                &PathBuf::from("/tmp/my file.cpp"),
                &PathBuf::from("/tmp/talos out"),
                false,
            );
        assert_eq!(
            unix,
            "g++ '/tmp/my file.cpp' -o '/tmp/talos out' && '/tmp/talos out'"
        );

        let windows = lang
            .render_command(
                "g++ {file} -o {output} && {output}",
                &PathBuf::from(r"C:\my file.cpp"),
                &PathBuf::from(r"C:\talos out.exe"),
                true,
            );
        assert_eq!(
            windows,
            r#"g++ "C:\my file.cpp" -o "C:\talos out.exe" && "C:\talos out.exe""#
        );
    }

    #[test]
    fn build_plan_renders_the_build_template_and_output_path() {
        let lang = Language {
            id: "c".into(),
            name: "C".into(),
            extensions: vec![".c".into()],
            lsp: None,
            run: Some("gcc {file} -o {output} && {output}".into()),
            build: Some("gcc {file} -o {output}".into()),
            paths: vec![],
        };
        let (command, output) = lang
            .build_plan(&PathBuf::from("/tmp/main.c"))
            .expect("C has a build command");
        assert!(command.starts_with("gcc '/tmp/main.c' -o '"));
        assert!(!command.contains("&&"));
        assert!(output.to_string_lossy().contains("talos_c_"));
    }

    #[test]
    fn interpreted_languages_have_no_build_plan() {
        let lang = Language {
            id: "python".into(),
            name: "Python".into(),
            extensions: vec![".py".into()],
            lsp: None,
            run: Some("python3 {file}".into()),
            build: None,
            paths: vec![],
        };
        assert!(lang.build_plan(&PathBuf::from("/tmp/main.py")).is_none());
    }

    fn temp_dir(label: &str) -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "talos-core-language-{label}-{}-{nonce}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_config(dir: &Path, name: &str, value: serde_json::Value) {
        fs::write(dir.join(name), value.to_string()).unwrap();
    }

    #[test]
    fn bundled_languages_cover_all_desktop_runners() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../languages");
        let registry = Registry::load_dir(&dir).unwrap();
        assert!(
            registry.all().len() >= 50,
            "expected at least 50 bundled runnable languages, found {}",
            registry.all().len()
        );
        for lang in registry.all() {
            assert!(
                lang.run.as_ref().is_some_and(|run| !run.is_empty()),
                "{} must expose a run command",
                lang.id
            );
            assert!(lang.validate().is_ok(), "{} must validate: {:?}", lang.id, lang.validate());
        }
        for id in [
            "c", "cpp", "rust", "go", "java", "python", "javascript", "typescript", "bash",
            "php", "ruby", "r", "sql", "perl", "lua", "kotlin", "scala", "swift", "dart",
            "julia", "haskell", "ocaml", "elixir", "erlang", "clojure", "groovy", "crystal",
            "nim", "zig", "d", "fortran", "pascal", "tcl", "racket", "scheme", "verilog",
            "vhdl", "octave", "assembly", "cobol", "prolog", "solidity", "webassembly",
            "csharp", "fsharp", "powershell", "zsh", "fish", "awk", "raku", "commonlisp",
            "coffeescript", "nushell", "vala", "odin", "hare",
        ] {
            assert!(registry.by_id(id).is_some(), "missing {id}");
        }
        for id in ["c", "cpp", "rust"] {
            let run = registry.by_id(id).unwrap().run.as_deref().unwrap();
            assert!(run.contains("{output}"), "{id} must use a temp output");
        }
        for id in [
            "c", "cpp", "rust", "go", "java", "typescript", "kotlin", "scala", "swift", "dart",
            "haskell", "groovy", "crystal", "nim", "zig", "d", "fortran", "pascal", "assembly",
            "cobol", "webassembly", "csharp", "vala", "odin", "hare", "solidity", "vhdl",
        ] {
            assert!(
                registry.by_id(id).unwrap().build.is_some(),
                "{id} must expose a build command"
            );
        }
        for id in [
            "python", "javascript", "bash", "php", "ruby", "r", "sql", "perl", "lua", "julia",
            "ocaml", "elixir", "erlang", "clojure", "tcl", "racket", "scheme", "octave",
            "prolog", "fsharp", "powershell", "zsh", "fish", "awk", "raku", "commonlisp",
            "coffeescript", "nushell",
        ] {
            assert!(
                registry.by_id(id).unwrap().build.is_none(),
                "{id} is interpreted and must not claim a build step"
            );
        }
    }

    #[test]
    fn invalid_and_conflicting_plugin_configs_are_skipped_not_fatal() {
        let dir = temp_dir("plugins");
        // Sorted first within the directory, so this is the deterministic
        // owner that later duplicate id/extension configs must not replace.
        write_config(
            &dir,
            "00-good.json",
            serde_json::json!({
                "id": "good",
                "name": "Good",
                "extensions": [".good"],
                "run": "good {file}",
                "paths": []
            }),
        );
        fs::write(dir.join("broken.json"), "{not json").unwrap();
        write_config(
            &dir,
            "missing-file-token.json",
            serde_json::json!({
                "id": "badrun",
                "name": "Bad Run",
                "extensions": [".badrun"],
                "run": "echo nope",
                "paths": []
            }),
        );
        write_config(
            &dir,
            "control-character.json",
            serde_json::json!({
                "id": "control",
                "name": "Control",
                "extensions": [".ctl"],
                "run": "tool {file}\nrm -rf /",
                "paths": []
            }),
        );
        write_config(
            &dir,
            "duplicate-id.json",
            serde_json::json!({
                "id": "good",
                "name": "Impostor",
                "extensions": [".impostor"],
                "run": "impostor {file}",
                "paths": []
            }),
        );
        write_config(
            &dir,
            "duplicate-extension.json",
            serde_json::json!({
                "id": "stealer",
                "name": "Stealer",
                "extensions": [".GOOD"],
                "run": "stealer {file}",
                "paths": []
            }),
        );

        let registry = Registry::load_dir(&dir).unwrap();
        assert_eq!(registry.all().len(), 1);
        assert_eq!(registry.all()[0].id, "good");
        assert_eq!(registry.detect(Path::new("x.gooD")).unwrap().id, "good");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn merge_never_lets_a_plugin_directory_hijack_bundled_languages() {
        let bundled_dir = temp_dir("bundled");
        write_config(
            &bundled_dir,
            "good.json",
            serde_json::json!({
                "id": "good",
                "name": "Good",
                "extensions": [".good"],
                "run": "good {file}",
                "paths": []
            }),
        );
        let plugin_dir = temp_dir("plugin");
        write_config(
            &plugin_dir,
            "stealer.json",
            serde_json::json!({
                "id": "stealer",
                "name": "Stealer",
                "extensions": [".GOOD"],
                "run": "stealer {file}",
                "paths": []
            }),
        );
        write_config(
            &plugin_dir,
            "extra.json",
            serde_json::json!({
                "id": "extra",
                "name": "Extra",
                "extensions": [".extra"],
                "run": "extra {file}",
                "paths": []
            }),
        );
        write_config(
            &plugin_dir,
            "impostor.json",
            serde_json::json!({
                "id": "good",
                "name": "Impostor",
                "extensions": [".impostor"],
                "run": "impostor {file}",
                "paths": []
            }),
        );

        let mut merged = Registry::load_dir(&bundled_dir).unwrap();
        merged.merge_from(&Registry::load_dir(&plugin_dir).unwrap());

        assert_eq!(merged.all().len(), 2, "bundled language plus the one honest addition");
        assert_eq!(merged.detect(Path::new("x.good")).unwrap().id, "good");
        assert_eq!(merged.detect(Path::new("x.extra")).unwrap().id, "extra");
        assert!(merged.detect(Path::new("x.impostor")).is_none());
        fs::remove_dir_all(&bundled_dir).unwrap();
        fs::remove_dir_all(&plugin_dir).unwrap();
    }

    #[test]
    fn validation_rejects_unsafe_language_metadata() {
        let base = Language {
            id: "demo".into(),
            name: "Demo".into(),
            extensions: vec![".demo".into()],
            lsp: None,
            run: Some("demo {file}".into()),
            build: None,
            paths: vec![],
        };
        assert!(base.validate().is_ok());

        let mut bad_id = base.clone();
        bad_id.id = "bad id".into();
        assert!(bad_id.validate().is_err());

        let mut bad_extension = base.clone();
        bad_extension.extensions = vec!["demo".into()];
        assert!(bad_extension.validate().is_err());

        let mut bad_run = base.clone();
        bad_run.run = Some("demo".into());
        assert!(bad_run.validate().is_err());

        let mut bad_name = base.clone();
        bad_name.name = "Bad\nName".into();
        assert!(bad_name.validate().is_err());

        let mut bad_lsp = base.clone();
        bad_lsp.lsp = Some(LspConfig {
            command: "server\nrm".into(),
            args: vec![],
        });
        assert!(bad_lsp.validate().is_err());
    }
}
