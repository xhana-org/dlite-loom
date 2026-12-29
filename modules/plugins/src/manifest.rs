//! `plugin.toml`: what a plugin is. Its scripts and when each runs, its data files, and its guide for agents.
use super::Result;
use loom_contract::Span;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeSet;
use std::path::{Component, Path};

pub const FILE: &str = "plugin.toml";

/// How the text of a manifest is read; the app injects the reader of its files.
pub type Decode = fn(&str) -> Result<Manifest>;

#[derive(Clone, Default, PartialEq, Debug, Deserialize)]
pub struct Manifest {
    /// What agents read of the plugin, as the documents write words. With none, agents do not know of it.
    description: Option<Value>,
    #[serde(default)]
    blocks: Vec<Value>,
    #[serde(default)]
    pub data: Vec<Data>,
    #[serde(default)]
    pub scripts: Vec<Script>,
}

/// A file the app gives the view and writes for it.
#[derive(Clone, PartialEq, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Data {
    pub file: String,
    /// How many copies there are; `All`: one, the file itself.
    #[serde(default = "one")]
    pub per: Span,
}

fn one() -> Span {
    Span::All
}

#[derive(Clone, PartialEq, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Script {
    /// A command line, run in the plugin's folder.
    pub run: String,
    #[serde(rename = "while")]
    pub when: While,
}

/// What keeps a script running.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum While {
    /// Someone has the plugin's view open.
    View,
    /// A session it is placed for is open.
    Placed,
    /// It is placed for anyone at all.
    App,
    /// Nothing: it runs once for each request, and what it prints is the answer.
    Call,
}

/// A path below the folder it is looked up in: where a copy can be put for each of many.
fn below(path: &str) -> bool {
    !path.is_empty() && Path::new(path).components().all(|c| matches!(c, Component::Normal(_)))
}

impl Manifest {
    /// The manifest a file holds, once what it says holds together.
    pub fn open(self) -> Result<Self> {
        let mut data = BTreeSet::new();
        let holds = (self.description.is_some() || self.blocks.is_empty())
            && self.data.iter().all(|d| (d.per == Span::All || below(&d.file)) && data.insert(&d.file))
            && self.scripts.iter().filter(|s| s.when == While::Call).count() <= 1;
        if holds { Ok(self) } else { Err("FORMAT") }
    }

    /// The part for agents, in the form the documents take; none when it says nothing to them.
    pub fn guide(&self) -> Option<Value> {
        let description = self.description.as_ref()?;
        Some(serde_json::json!({ "description": description, "blocks": self.blocks }))
    }

    /// The script that answers requests by running.
    pub fn call(&self) -> Option<&Script> {
        self.scripts.iter().find(|s| s.when == While::Call)
    }
}

#[cfg(test)]
#[test]
fn a_manifest_that_does_not_hold_together_is_refused() {
    use serde_json::json;
    let open = |value: Value| serde_json::from_value::<Manifest>(value).map_err(|_| "FORMAT").and_then(Manifest::open);
    let words = json!({ "text": "a" });
    let all = open(json!({ "description": words, "blocks": [{ "body": words }],
        "data": [{ "file": "a.jsonc", "per": "session" }, { "file": "sub/b.json" }, { "file": "../../notes.json" }],
        "scripts": [{ "run": "python a.py", "while": "view" }, { "run": ".venv/bin/python 'b c.py' --x", "while": "placed" }, { "run": "tool.exe", "while": "app" }, { "run": "npx -y d", "while": "call" }] })).unwrap();
    assert_eq!((all.data[0].per, all.data[1].per), (Span::Session, Span::All));
    assert_eq!(all.call().unwrap().run, "npx -y d");
    assert!(all.guide().is_some());
    assert_eq!(open(json!({})).unwrap().guide(), None, "nothing for agents");
    assert_eq!(open(json!({ "later": 1 })), open(json!({})), "a field the app does not know is read past");
    for (why, bad) in [
        ("words with no line to list them by", json!({ "blocks": [{ "body": words }] })),
        ("a script with a condition the app does not know", json!({ "scripts": [{ "run": "a", "while": "view", "hosts": [] }] })),
        ("a copy with no place of its own", json!({ "data": [{ "file": "../a.json", "per": "session" }] })),
        ("the same data twice", json!({ "data": [{ "file": "a" }, { "file": "a", "per": "session" }] })),
        ("two to answer", json!({ "scripts": [{ "run": "a", "while": "call" }, { "run": "b", "while": "call" }] })),
        ("no such time", json!({ "scripts": [{ "run": "a", "while": "always" }] })),
        ("no time", json!({ "scripts": [{ "run": "a" }] })),
    ] {
        assert_eq!(open(bad), Err("FORMAT"), "{why}");
    }
}
