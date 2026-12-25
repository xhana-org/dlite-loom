//! Where a plugin's data files are: the one in its folder, or the copy of a session or a workspace. Reading,
//! saving, following and telling agents all ask here.
use super::{Data, Result, Shelf, read};
use loom_contract::Span;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// For whom a data file is looked up.
#[derive(Clone, Default, PartialEq, Eq, Hash, Debug, Serialize, Deserialize)]
pub struct At {
    pub session: Option<String>,
    pub workspace: Option<String>,
}

/// What a view asks to keep: the whole of one data file.
#[derive(Deserialize)]
pub struct Save {
    name: String,
    file: String,
    #[serde(flatten)]
    at: At,
    text: String,
}

/// A data file as it is for one session.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct DataFile {
    pub file: String,
    pub path: PathBuf,
}

impl Shelf {
    pub(crate) fn declared(&self, name: &str, file: &str) -> Result<Data> {
        self.manifest(name)?.data.into_iter().find(|d| d.file == file).ok_or("PLUGIN_UNDECLARED")
    }

    /// The path of `data` for `at`; none when there is no session or workspace to have a copy.
    pub(crate) fn place(&self, name: &str, data: &Data, at: &At) -> Option<PathBuf> {
        let folder = match data.per {
            Span::All => self.root().to_path_buf(),
            Span::Session => loom_storage_io::seat_values(at.session.as_ref()?),
            Span::Workspace => loom_storage_io::workspace_values(at.workspace.as_ref()?),
        };
        Some(folder.join(name).join(&data.file))
    }

    /// What a copy starts as: the file in the plugin's folder.
    pub(crate) fn form(&self, name: &str, file: &str) -> String {
        read(&self.root().join(name).join(file)).unwrap_or_else(|_| "{}".to_owned())
    }

    /// The text of a data file for `at`. Until there is a copy, the form is what there is to show.
    pub(crate) fn text(&self, name: &str, file: &str, at: &At) -> Result<String> {
        let data = self.declared(name, file)?;
        if data.per != Span::All && let Some(path) = self.place(name, &data, at) {
            match read(&path) {
                Err("PLUGIN_MISSING") => {}
                text => return text,
            }
        }
        read(&self.root().join(name).join(file))
    }

    /// The plugin's data files as the session at `at` has them, each there to be read and written.
    pub fn copies(&self, name: &str, at: &At) -> Vec<DataFile> {
        let data = self.manifest(name).map(|m| m.data).unwrap_or_default();
        data.into_iter().filter_map(|data| {
            let path = self.place(name, &data, at)?;
            if data.per != Span::All {
                // What was written stays. When it cannot be put there, the agent's own write says why.
                let _ = path.parent().map_or(Ok(()), std::fs::create_dir_all)
                    .and_then(|()| std::fs::File::create_new(&path))
                    .and_then(|mut new| std::io::Write::write_all(&mut new, self.form(name, &data.file).as_bytes()));
            }
            Some(DataFile { file: data.file, path })
        }).collect()
    }

    /// Keeps what a view saves, in one step.
    pub fn save(&self, save: Save) -> Result<()> {
        let data = self.declared(&save.name, &save.file)?;
        let path = self.place(&save.name, &data, &save.at).ok_or("PLUGIN_NOWHERE")?;
        loom_storage_io::replace(&path, save.text.as_bytes()).map_err(|_| "PLUGIN_WRITE")
    }
}

#[cfg(test)]
#[test]
fn each_file_has_as_many_copies_as_it_says_and_only_those_are_saved() {
    let desk = super::tests::Desk::new();
    desk.write("p", "plugin.toml", r#"{ "data": [{ "file": "s.jsonc", "per": "session" }, { "file": "w.jsonc", "per": "workspace" }, { "file": "a.json" }] }"#);
    for file in ["s.jsonc", "w.jsonc", "a.json"] { desk.write("p", file, "// form\n{}"); }
    let [one, two, other] = ["data-test-1", "data-test-2", "data-test-3"];
    let at = |session: &str, workspace: &str| At { session: Some(session.into()), workspace: Some(workspace.into()) };
    let save = |file: &str, at: &At, text: &str| desk.shelf.save(Save { name: "p".into(), file: file.into(), at: at.clone(), text: text.into() });
    let text = |file: &str, at: &At| desk.shelf.text("p", file, at).unwrap();
    let (a, b, c) = (at(one, one), at(two, one), at(other, other));
    for file in ["s.jsonc", "w.jsonc", "a.json"] {
        assert_eq!(text(file, &a), "// form\n{}", "{file} before anyone wrote it");
        save(file, &a, "[1]").unwrap();
    }
    assert_eq!([&a, &b, &c].map(|at| text("s.jsonc", at)), ["[1]", "// form\n{}", "// form\n{}"]);
    assert_eq!([&a, &b, &c].map(|at| text("w.jsonc", at)), ["[1]", "[1]", "// form\n{}"]);
    assert_eq!([&a, &b, &c].map(|at| text("a.json", at)), ["[1]", "[1]", "[1]"]);
    // An agent finds each of its own there, as it was left.
    let copies = desk.shelf.copies("p", &b);
    let found: Vec<_> = copies.iter().map(|c| (c.file.as_str(), std::fs::read_to_string(&c.path).unwrap())).collect();
    assert_eq!(found, [("s.jsonc", "// form\n{}".to_owned()), ("w.jsonc", "[1]".to_owned()), ("a.json", "[1]".to_owned())]);
    for file in ["plugin.toml", "../p/a.json", "package.json", "index.html"] {
        assert_eq!(save(file, &a, "{}"), Err("PLUGIN_UNDECLARED"), "{file}");
    }
    assert_eq!(save("s.jsonc", &At::default(), "{}"), Err("PLUGIN_NOWHERE"));
    for id in [one, two, other] {
        let _ = std::fs::remove_dir_all(loom_storage_io::seat_values(id));
        let _ = std::fs::remove_dir_all(loom_storage_io::workspace_values(id));
    }
}
