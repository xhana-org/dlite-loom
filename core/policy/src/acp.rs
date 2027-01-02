//! `acp.json`: what the user decides of each agent. The agents it names are the ones in use; what an
//! entry leaves out stays the app's own, so an empty entry follows the app's defaults as they change.
//! What the agents say of themselves (options, usage, troubles) is not here: their modules keep it.

use super::Store;
use loom_contract::{AgentSetup, XHANA_BIN, XHANA_HOST, XHANA_SESSION};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

pub fn acp_schema() -> Value {
    serde_json::from_str(include_str!("../acp.schema.json")).expect("valid ACP schema")
}

/// The file before the user has one: the agents a new user starts with.
pub const ACP_TEMPLATE: &str = r#"{
  "$schema": "./acp.schema.json",
  "agents": {
    "antigravity": {},
    "claude": {},
    "codex": {}
  }
}
"#;

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct AcpFile {
    #[serde(rename = "$schema", skip_serializing_if = "Option::is_none")]
    _schema: Option<String>,
    agents: BTreeMap<String, AcpEntry>,
}

impl Default for AcpFile {
    fn default() -> Self {
        serde_json::from_str(ACP_TEMPLATE).expect("valid ACP template")
    }
}

/// One agent in use. Only what the user changed is set.
#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(default, deny_unknown_fields)]
pub struct AcpEntry {
    /// False turns the agent off and keeps the rest of the entry.
    #[serde(skip_serializing_if = "Clone::clone")]
    pub enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub args: Option<Vec<String>>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub env: BTreeMap<String, String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mode: Option<String>,
}

impl Default for AcpEntry {
    fn default() -> Self {
        Self { enabled: true, name: None, command: None, args: None, env: BTreeMap::new(), mode: None }
    }
}

#[derive(Default)]
pub(super) struct Config {
    file: AcpFile,
    pub problem: Option<&'static str>,
}

impl AcpFile {
    fn validate(&self) -> Result<(), &'static str> {
        for (key, entry) in &self.agents {
            if key.is_empty() || !key.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
                || matches!(key.as_str(), "." | ".." | "__proto__")
                || entry.name.iter().chain(&entry.command).any(|v| v.trim().is_empty() || v.contains('\0'))
                || entry.args.iter().flatten().chain(&entry.mode).any(|word| word.contains('\0'))
            {
                return Err("VALUE");
            }
            for (name, value) in &entry.env {
                if name.is_empty() || name.contains(['=', '\0']) || value.contains('\0')
                    || [XHANA_BIN, XHANA_HOST, XHANA_SESSION, "PATH"].iter().any(|k| name.eq_ignore_ascii_case(k))
                {
                    return Err("ENV");
                }
            }
        }
        Ok(())
    }

    /// Whether the user has set anything of `agent`, off or not.
    pub fn names(&self, agent: &str) -> bool {
        self.agents.contains_key(agent)
    }

    pub fn setups(&self) -> impl Iterator<Item = AgentSetup<'_, String, &BTreeMap<String, String>>> {
        self.agents.iter().map(|(key, e)| AgentSetup {
            key, enabled: e.enabled, name: e.name.as_deref(), command: e.command.as_deref(), args: e.args.as_deref(), env: &e.env,
            mode: e.mode.as_deref().map(str::trim),
        })
    }
}

impl Store {
    /// Changes the entries: written to the file before the agents are set up from it, and told to the
    /// subscribers after. `RELOAD` while the file as last read has a problem.
    pub fn edit_acp(&self,
        edit: impl FnOnce(&mut BTreeMap<String, AcpEntry>) -> Result<(), &'static str>,
        persist: impl FnOnce(&AcpFile, &AcpFile) -> Result<(), &'static str>,
        install: impl FnOnce(&AcpFile) -> Result<(), &'static str>,
    ) -> Result<(), &'static str> {
        let mut acp = self.acp.lock().unwrap();
        if acp.problem.is_some() { return Err("RELOAD"); }
        let mut file = acp.file.clone();
        edit(&mut file.agents)?;
        file.validate()?;
        persist(&acp.file, &file)?;
        install(&file)?;
        acp.file = file;
        drop(acp);
        self.notify(self.current());
        Ok(())
    }

    /// The entries in force, also during an unfinished edit of the file.
    pub fn with_acp<T>(&self, read: impl FnOnce(&AcpFile) -> T) -> T {
        read(&self.acp.lock().unwrap().file)
    }

    /// Takes the file's content and tells the subscribers. An invalid one leaves the last valid in force.
    pub fn load_acp(&self, file: Result<AcpFile, &'static str>, install: impl FnOnce(&AcpFile) -> Result<(), &'static str>) -> Result<(), &'static str> {
        let mut acp = self.acp.lock().unwrap();
        let result = file.and_then(|file| {
            file.validate()?;
            install(&file)?;
            acp.file = file;
            Ok(())
        });
        acp.problem = result.err();
        drop(acp);
        self.notify(self.current());
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::{Arc, atomic::{AtomicU32, Ordering}};

    fn file(agents: Value) -> AcpFile {
        serde_json::from_value(json!({ "agents": agents })).unwrap()
    }

    fn on(file: &AcpFile) -> Vec<&str> {
        file.setups().filter(|s| s.enabled).map(|s| s.key).collect()
    }

    #[test]
    fn a_new_user_starts_with_three_and_the_schema_examples_are_valid() {
        assert_eq!(on(&AcpFile::default()), ["antigravity", "claude", "codex"]);
        let schema = acp_schema();
        for agents in schema["properties"]["agents"]["examples"].as_array().unwrap() {
            file(agents.clone()).validate().unwrap();
        }
        // What the schema lets an editor write and what is read here are the same fields.
        let fields = schema["properties"]["agents"]["additionalProperties"]["properties"].as_object().unwrap();
        let full = AcpEntry { enabled: false, name: Some("n".into()), command: Some("c".into()), args: Some(vec![]), env: [("E".into(), "v".into())].into(), mode: Some("m".into()) };
        assert_eq!(serde_json::to_value(full).unwrap().as_object().unwrap().keys().collect::<Vec<_>>(), fields.keys().collect::<Vec<_>>());
    }

    #[test]
    fn an_agent_is_in_use_when_named_unless_turned_off_which_keeps_its_arguments() {
        let store = Store::default();
        let written = std::cell::RefCell::new(Value::Null);
        let edit = |change: &dyn Fn(&mut BTreeMap<String, AcpEntry>)| store.edit_acp(|agents| { change(agents); Ok(()) },
            |_, next| { *written.borrow_mut() = serde_json::to_value(next).unwrap()["agents"].take(); Ok(()) }, |_| Ok(()));
        store.load_acp(Ok(file(json!({ "claude": {}, "goose": { "args": ["acp", "--x"] } }))), |_| Ok(())).unwrap();
        assert_eq!(store.with_acp(|f| on(f).len()), 2);
        edit(&|agents| agents.get_mut("goose").unwrap().enabled = false).unwrap();
        assert_eq!(*written.borrow(), json!({ "claude": {}, "goose": { "enabled": false, "args": ["acp", "--x"] } }), "nothing of the app's defaults is written out");
        assert_eq!(store.with_acp(|f| on(f).join(" ")), "claude");
        edit(&|agents| agents.get_mut("goose").unwrap().enabled = true).unwrap();
        assert_eq!(*written.borrow(), json!({ "claude": {}, "goose": { "args": ["acp", "--x"] } }));
    }

    #[test]
    fn unknown_fields_and_shapes_are_refused() {
        for entry in [json!({"command":["tool"]}), json!({"args":[2]}), json!({"enabled":"no"}),
            json!({"options":{"mode":"auto"}}), json!({"appendArgs":["flag"]})] {
            assert!(serde_json::from_value::<AcpFile>(json!({"agents":{"a":entry}})).is_err());
        }
    }

    #[test]
    fn subscribers_hear_each_change_and_never_see_the_environment() {
        let store = Store::default();
        let heard = Arc::new(AtomicU32::new(0));
        let count = heard.clone();
        store.subscribe(move |_| { count.fetch_add(1, Ordering::SeqCst); });
        store.load_acp(Ok(file(json!({ "antigravity": { "args": ["acp", "--custom"], "env": { "SECRET": "private" } } }))), |_| Ok(())).unwrap();
        assert_eq!(heard.load(Ordering::SeqCst), 2);
        assert!(!serde_json::to_string(&store.view()).unwrap().contains("private"));
        assert_eq!(store.load_acp(Err("FORMAT"), |_| unreachable!()), Err("FORMAT"));
        store.with_acp(|file| assert_eq!(file.agents["antigravity"].args.as_ref().unwrap()[1], "--custom"));
        assert_eq!(store.view().acp_problem, Some("FORMAT"));
        assert_eq!(store.edit_acp(|_| unreachable!(), |_, _| unreachable!(), |_| unreachable!()), Err("RELOAD"));
        assert_eq!(heard.load(Ordering::SeqCst), 3, "a problem is news too");
    }

    #[test]
    fn invalid_entries_do_not_reach_the_runtime() {
        let store = Store::default();
        for agents in [json!({"a:b":{}}), json!({"a":{"env":{"xhana_session":"x"}}}),
            json!({"a":{"command":" "}}), json!({"a":{"args":["x\u{0}"]}})] {
            assert!(store.load_acp(Ok(file(agents)), |_| unreachable!()).is_err());
        }
    }
}
