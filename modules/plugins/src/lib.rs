//! Plugins: folders the user keeps, each with a view, data files, scripts and a guide for agents as its
//! manifest says. The app carries data and letters; what they are for is the plugin's.
mod bundled;
mod data;
mod folders;
mod manifest;
mod scripts;
mod subscription;
pub use bundled::install;
pub use data::{At, DataFile, Save};
pub use folders::watch_folders;
pub use manifest::{Data, Decode, Manifest, Script, While};
pub use scripts::{Desk, Held, Letter, Placed, Said, ScriptState, Scripts, State, World};
pub use subscription::{Followed, Read, Source, Watches};
use loom_contract::{Span, is_node_id};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

type Result<T> = std::result::Result<T, &'static str>;

const VIEW: &str = "index.html";
const MAX_ICON_BYTES: u64 = 256 * 1024;
const ICON_CANDIDATES: &[(&str, &str)] = &[
    ("icon.webp", "image/webp"),
    ("icon.png", "image/png"),
    ("icon.svg", "image/svg+xml"),
];

#[derive(Deserialize)]
pub struct Query {
    name: String,
}

#[derive(Serialize)]
pub struct Catalog {
    directory: PathBuf,
    names: Vec<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    icons: BTreeMap<String, String>,
}

fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3f) as usize] as char);
        out.push(if chunk.len() > 1 { TABLE[((n >> 6) & 0x3f) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[(n & 0x3f) as usize] as char } else { '=' });
    }
    out
}

fn valid_icon_bytes(file: &str, bytes: &[u8]) -> bool {
    match file {
        "icon.png" => bytes.len() >= 8 && bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "icon.webp" => bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP",
        "icon.svg" => {
            let Ok(text) = std::str::from_utf8(bytes) else { return false };
            let lower = text.to_ascii_lowercase();
            lower.contains("<svg")
                && !lower.contains("<script")
                && !lower.contains("<foreignobject")
                && !lower.contains("javascript:")
                && !has_svg_event_attr(&lower)
        }
        _ => false,
    }
}

fn has_svg_event_attr(lower: &str) -> bool {
    let bytes = lower.as_bytes();
    let mut i = 0;
    while i + 3 < bytes.len() {
        if (bytes[i].is_ascii_whitespace() || bytes[i] == b'<')
            && bytes[i + 1] == b'o'
            && bytes[i + 2] == b'n'
            && bytes[i + 3].is_ascii_alphabetic()
        {
            let mut j = i + 4;
            while j < bytes.len() && bytes[j].is_ascii_alphabetic() {
                j += 1;
            }
            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            if j < bytes.len() && bytes[j] == b'=' {
                return true;
            }
        }
        i += 1;
    }
    false
}

fn read_plugin_icon(dir: &Path) -> Option<String> {
    for &(file, mime) in ICON_CANDIDATES {
        let path = dir.join(file);
        let Ok(meta) = fs::symlink_metadata(&path) else { continue };
        if !meta.file_type().is_file() || meta.len() == 0 || meta.len() > MAX_ICON_BYTES {
            continue;
        }
        let Ok(bytes) = fs::read(&path) else { continue };
        if !valid_icon_bytes(file, &bytes) {
            continue;
        }
        return Some(format!("data:{mime};base64,{}", encode_base64(&bytes)));
    }
    None
}

/// What a view is opened with.
#[derive(Serialize)]
pub struct View {
    /// Its document; none for a plugin with nothing to show.
    html: Option<String>,
    /// The data files it gets and may save.
    data: Vec<String>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn read(path: &Path) -> Result<String> {
    let text = fs::read_to_string(path).map_err(|e| match e.kind() {
        ErrorKind::NotFound => "PLUGIN_MISSING",
        ErrorKind::InvalidData => "PLUGIN_FORMAT",
        _ => "PLUGIN_READ",
    })?;
    // Some shells put a mark at the head of a UTF-8 file.
    Ok(text.strip_prefix('\u{feff}').map_or(text.clone(), str::to_owned))
}

/// The folder plugins are installed in, and how their manifests are read.
#[derive(Clone)]
pub struct Shelf {
    root: PathBuf,
    decode: Decode,
}

/// A plugin that has something to say to agents.
pub struct Guide {
    pub name: String,
    /// Its words, in the form the documents take, or why its manifest cannot be read.
    pub words: Result<Value>,
    /// Its data files, each with the form its copies start as; none for the one file in its folder.
    pub data: Vec<(String, Option<String>)>,
    pub has_view: bool,
}

impl Shelf {
    pub fn new(root: PathBuf, decode: Decode) -> Self {
        Self { root, decode }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    fn dir(&self, name: &str) -> Result<PathBuf> {
        if !is_node_id(name) { return Err("PLUGIN_NAME"); }
        let dir = self.root.join(name);
        match fs::metadata(&dir) {
            Ok(meta) if meta.is_dir() => Ok(dir),
            Err(e) if e.kind() != ErrorKind::NotFound => Err("PLUGIN_READ"),
            _ => Err("PLUGIN_MISSING"),
        }
    }

    /// Whether plugin `name` has no folder. One that cannot be looked at is not taken for deleted.
    pub fn removed(&self, name: &str) -> bool {
        self.dir(name) == Err("PLUGIN_MISSING")
    }

    /// The folder of plugin `name`, once it holds a view or a manifest.
    fn installed(&self, name: &str) -> Result<PathBuf> {
        let dir = self.dir(name)?;
        if [VIEW, manifest::FILE].iter().any(|file| dir.join(file).is_file()) { Ok(dir) } else { Err("PLUGIN_MISSING") }
    }

    pub fn names(&self) -> Vec<String> {
        let entries = fs::read_dir(&self.root).into_iter().flatten().flatten();
        let mut names: Vec<String> = entries.filter_map(|e| e.file_name().into_string().ok()).filter(|name| self.installed(name).is_ok()).collect();
        names.sort();
        names
    }

    pub fn list(&self) -> Catalog {
        let names = self.names();
        let mut icons = BTreeMap::new();
        for name in &names {
            if let Ok(dir) = self.dir(name)
                && let Some(uri) = read_plugin_icon(&dir)
            {
                icons.insert(name.clone(), uri);
            }
        }
        Catalog { directory: self.root.clone(), names, icons }
    }

    pub fn has_view(&self, name: &str) -> bool {
        self.dir(name).is_ok_and(|dir| dir.join(VIEW).is_file())
    }

    /// What plugin `name` says it is; one with only a view says nothing.
    pub fn manifest(&self, name: &str) -> Result<Manifest> {
        let dir = self.installed(name)?;
        match read(&dir.join(manifest::FILE)) {
            Err("PLUGIN_MISSING") => Ok(Manifest::default()),
            text => (self.decode)(&text?).map_err(|_| "PLUGIN_MANIFEST"),
        }
    }

    pub fn view(&self, query: Query) -> Result<View> {
        let dir = self.installed(&query.name)?;
        let html = match read(&dir.join(VIEW)) {
            Err("PLUGIN_MISSING") => None,
            html => Some(html?),
        };
        // Why a manifest cannot be read is told with how its scripts stand.
        let data = self.manifest(&query.name).map(|m| m.data.into_iter().map(|d| d.file).collect()).unwrap_or_default();
        Ok(View { html, data })
    }

    /// Every plugin with something to say to agents, and those that may have but cannot be read.
    pub fn guides(&self) -> Vec<Guide> {
        self.names().into_iter().filter_map(|name| {
            let has_view = self.has_view(&name);
            let manifest = match self.manifest(&name) {
                Ok(manifest) => manifest,
                Err(why) => return Some(Guide { name, words: Err(why), data: Vec::new(), has_view }),
            };
            let words = manifest.guide()?;
            let form = |d: &Data| if d.per == Span::All { None } else { Some(self.form(&name, &d.file)) };
            let data = manifest.data.iter().map(|d| (d.file.clone(), form(d))).collect();
            Some(Guide { name, words: Ok(words), data, has_view })
        }).collect()
    }

    /// The variables in the plugin's `.env`, when it has one.
    fn env(&self, dir: &Path) -> Vec<(String, String)> {
        let text = read(&dir.join(".env")).unwrap_or_default();
        text.lines().filter_map(variable).collect()
    }

    /// What a reviewer is asked: which plugin, what of it runs and when, and the language to answer in.
    pub fn review(&self, query: Query) -> Result<String> {
        let dir = self.installed(&query.name)?;
        let scripts = match self.manifest(&query.name) {
            Err(why) => format!("- `{}` cannot be read ({why}), so nothing runs as it is.\n", manifest::FILE),
            Ok(manifest) if manifest.scripts.is_empty() => "- Scripts it runs: none\n".to_owned(),
            Ok(manifest) => std::iter::once("- Scripts it runs:\n".to_owned()).chain(manifest.scripts.iter().map(|s| {
                let when = match s.when {
                    While::View => "while its view is open",
                    While::Placed => "while a session it is placed for is open",
                    While::App => "while the app is open and it is placed",
                    While::Call => "once for each request",
                };
                format!("  - `{}`: {when}\n", s.run.replace('`', "'"))
            })).collect(),
        };
        Ok(format!("Review the security of the plugin \"{}\".\n\n- Folder: `{}`\n{scripts}\nRespond in the user's language. User language: {}",
            query.name, dir.display(), loom_policy::store().current().language))
    }
}

/// One line of a `.env`: `NAME=value`, the value in quotes or not.
fn variable(line: &str) -> Option<(String, String)> {
    let line = line.trim();
    let line = line.strip_prefix("export ").unwrap_or(line);
    let (name, value) = line.split_once('=').filter(|_| !line.starts_with('#'))?;
    let (name, value) = (name.trim(), value.trim());
    let bare = ['"', '\''].iter().find_map(|&q| value.strip_prefix(q)?.strip_suffix(q)).unwrap_or(value);
    (!name.is_empty() && !name.contains(char::is_whitespace)).then(|| (name.to_owned(), bare.to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Manifests as JSON: the TOML reader is the app's.
    pub(crate) fn decode(text: &str) -> Result<Manifest> {
        serde_json::from_str::<Manifest>(text).map_err(|_| "FORMAT").and_then(Manifest::open)
    }

    pub(crate) struct Desk {
        _tmp: tempfile::TempDir,
        pub shelf: Shelf,
    }

    impl Desk {
        pub fn new() -> Self {
            let tmp = tempfile::tempdir().unwrap();
            let shelf = Shelf::new(tmp.path().join("plugins"), decode);
            fs::create_dir(shelf.root()).unwrap();
            Self { _tmp: tmp, shelf }
        }
        pub fn write(&self, plugin: &str, file: &str, text: &str) {
            let path = self.shelf.root().join(plugin).join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }
    }

    fn query(name: &str) -> Query {
        Query { name: name.into() }
    }

    #[test]
    fn a_folder_with_a_view_or_a_manifest_is_a_plugin_whatever_else_is_in_it() {
        let desk = Desk::new();
        assert!(desk.shelf.names().is_empty());
        desk.write("notes", "readme.md", "x");
        desk.write("clock", "index.html", "<p>");
        desk.write("notion", "plugin.toml", r#"{ "scripts": [{ "run": "node server.mjs", "while": "placed" }] }"#);
        desk.write("notion", "server.mjs", "");
        desk.write("notion", "package.json", "{}");
        desk.write("notion", "node_modules/a/tool.exe", "MZ\0");
        assert_eq!(desk.shelf.names(), ["clock", "notion"]);
        assert_eq!(desk.shelf.manifest("clock"), Ok(Manifest::default()));
        assert_eq!(desk.shelf.manifest("notion").unwrap().scripts.len(), 1);
        assert_eq!(desk.shelf.view(query("clock")).unwrap().html.as_deref(), Some("<p>"));
        assert!(desk.shelf.view(query("notion")).unwrap().html.is_none());
        assert_eq!(desk.shelf.view(query("notes")).err(), Some("PLUGIN_MISSING"));
        // Neither has a word for agents.
        assert!(desk.shelf.guides().is_empty());
        desk.write("notion", "plugin.toml", "{ broken");
        assert_eq!(desk.shelf.guides()[0].words, Err("PLUGIN_MANIFEST"), "it is told of, to be mended");
        for name in ["", ".", "..", "../x", "x/y", "x\\y", "c:abc", "x.", "a b", "a_b", "Ab", "가"] {
            assert_eq!(desk.shelf.view(query(name)).err(), Some("PLUGIN_NAME"));
        }
    }

    #[test]
    fn a_review_names_what_runs_and_ends_with_the_users_language() {
        let desk = Desk::new();
        desk.write("cpu", "plugin.toml", r#"{ "scripts": [{ "run": "python a.py", "while": "view" }, { "run": "npx b", "while": "call" }] }"#);
        let text = desk.shelf.review(query("cpu")).unwrap();
        assert!(text.contains("  - `python a.py`: while its view is open\n  - `npx b`: once for each request\n"), "{text}");
        assert_eq!(text.lines().last(), Some("Respond in the user's language. User language: ko"));
        desk.write("cpu", "plugin.toml", "{}");
        assert!(desk.shelf.review(query("cpu")).unwrap().contains("- Scripts it runs: none\n"));
    }

    #[test]
    fn reads_the_variables_of_a_dot_env() {
        let desk = Desk::new();
        let dir = desk.shelf.root().to_path_buf();
        assert!(desk.shelf.env(&dir).is_empty());
        fs::write(dir.join(".env"), "# keys\nTOKEN=a=b\n export NAME = \"two words\" \n\nEMPTY=\nno line\nbad name=1\nQ='x'").unwrap();
        let expect = [("TOKEN", "a=b"), ("NAME", "two words"), ("EMPTY", ""), ("Q", "x")].map(|(n, v)| (n.to_owned(), v.to_owned()));
        assert_eq!(desk.shelf.env(&dir), expect);
    }

    #[test]
    fn loads_validated_plugin_icons_and_rejects_unsafe_or_spoofed_files() {
        let desk = Desk::new();
        desk.write("good-svg", "index.html", "<p>");
        desk.write("good-svg", "icon.svg", r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>"#);

        desk.write("bad-svg", "index.html", "<p>");
        desk.write("bad-svg", "icon.svg", r#"<svg onload="alert(1)"><script>x()</script></svg>"#);

        desk.write("spoof-png", "index.html", "<p>");
        desk.write("spoof-png", "icon.png", "not actually a png");

        desk.write("prio", "index.html", "<p>");
        let png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR";
        let webp_bytes = b"RIFF\x10\x00\x00\x00WEBPVP8 ";
        fs::write(desk.shelf.root().join("prio").join("icon.png"), png_bytes).unwrap();
        fs::write(desk.shelf.root().join("prio").join("icon.webp"), webp_bytes).unwrap();

        let catalog = desk.shelf.list();
        assert!(catalog.icons.get("good-svg").is_some_and(|u| u.starts_with("data:image/svg+xml;base64,")));
        assert!(!catalog.icons.contains_key("bad-svg"));
        assert!(!catalog.icons.contains_key("spoof-png"));
        assert!(catalog.icons.get("prio").is_some_and(|u| u.starts_with("data:image/webp;base64,")));
    }
}
