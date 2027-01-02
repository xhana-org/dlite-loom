use super::Store;
use loom_contract::{AcpLaunch, XHANA_BIN, XHANA_HOST, XHANA_SESSION};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

pub fn acp_schema() -> Value {
    serde_json::from_str(include_str!("../acp.schema.json")).expect("valid ACP schema")
}

pub const ACP_TEMPLATE: &str = r#"{
  "$schema": "./acp.schema.json",
  "agents": {}
}
"#;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn editor_template_and_schema_examples_are_valid() {
        let file: AcpFile = serde_json::from_str(ACP_TEMPLATE).unwrap();
        assert!(file.agents.is_empty());
        let schema = crate::acp_schema();
        for agents in schema["properties"]["agents"]["examples"].as_array().unwrap() {
            serde_json::from_value::<AcpFile>(json!({"agents":agents})).unwrap().validate().unwrap();
        }
    }

    #[test]
    fn only_launch_fields_are_accepted() {
        for entry in [json!({"command":["tool"]}), json!({"args":[2]}),
            json!({"options":{"mode":"auto"}}), json!({"appendArgs":["flag"]})] {
            assert!(serde_json::from_value::<AcpFile>(json!({"agents":{"a":entry}})).is_err());
        }
    }

    #[test]
    fn launch_changes_do_not_affect_permissions_or_expose_env() {
        let store = Store::default();
        let file = serde_json::from_value(json!({"agents":{"antigravity":{
            "args":["acp","--custom"], "env":{"SECRET":"private"}
        }}})).unwrap();
        store.load_acp(Ok(file), |_| Ok(())).unwrap();
        assert_eq!(store.permission_mode("antigravity").as_deref(), Some("auto"));
        assert!(!serde_json::to_string(&store.view()).unwrap().contains("private"));
        assert_eq!(store.load_acp(Err("FORMAT"), |_| unreachable!()), Err("FORMAT"));
        store.with_acp(|file| assert_eq!(file.agents["antigravity"].args.as_ref().unwrap()[1], "--custom"));
        assert_eq!(store.view().acp_problem, Some("FORMAT"));
    }

    #[test]
    fn invalid_entries_do_not_reach_the_runtime() {
        let store = Store::default();
        for agents in [json!({"a:b":{}}), json!({"a":{"env":{"xhana_session":"x"}}}),
            json!({"a":{"command":" "}}), json!({"a":{"args":["x\u{0}"]}})] {
            let file = serde_json::from_value(json!({"agents":agents})).unwrap();
            assert!(store.load_acp(Ok(file), |_| unreachable!()).is_err());
        }
    }
}

#[derive(Clone, Default, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct AcpFile {
    #[serde(rename = "$schema", skip_serializing_if = "Option::is_none")]
    _schema: Option<String>,
    agents: BTreeMap<String, Entry>,
}

#[derive(Clone, Default, Deserialize, Serialize, PartialEq)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
struct Entry {
    #[serde(skip_serializing_if = "Option::is_none")]
    name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    command: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    args: Option<Vec<String>>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    env: BTreeMap<String, String>,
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
                || entry.args.iter().flatten().any(|arg| arg.contains('\0'))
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

    pub fn launches(&self) -> impl Iterator<Item = AcpLaunch<'_, String, &BTreeMap<String, String>>> {
        self.agents.iter().map(|(key, e)| AcpLaunch {
            key, name: e.name.as_deref(), command: e.command.as_deref(), args: e.args.as_deref(), env: &e.env,
        })
    }
}

impl Store {
    /// Derive one change from the active launch, then commit the file before publishing.
    pub fn edit_acp_launch(&self, key: &str,
        edit: impl FnOnce() -> Result<Vec<String>, &'static str>,
        persist: impl FnOnce(&AcpFile, &AcpFile) -> Result<(), &'static str>,
        install: impl FnOnce(&AcpFile) -> Result<(), &'static str>,
    ) -> Result<(), &'static str> {
        let mut acp = self.acp.lock().unwrap();
        if acp.problem.is_some() { return Err("RELOAD"); }
        let mut file = acp.file.clone();
        if file.agents.is_empty() && file._schema.is_none() {
            file._schema = Some("./acp.schema.json".into());
        }
        file.agents.entry(key.into()).or_default().args = Some(edit()?);
        file.validate()?;
        persist(&acp.file, &file)?;
        install(&file)?;
        acp.file = file;
        Ok(())
    }

    /// Rebuild from the active settings when the catalog changes, even during an unfinished edit.
    pub fn with_acp<T>(&self, read: impl FnOnce(&AcpFile) -> T) -> T {
        read(&self.acp.lock().unwrap().file)
    }

    /// Invalid edits keep the last successfully installed launch definitions and defaults.
    pub fn load_acp(&self, file: Result<AcpFile, &'static str>, install: impl FnOnce(&AcpFile) -> Result<(), &'static str>) -> Result<(), &'static str> {
        let mut acp = self.acp.lock().unwrap();
        let result = file.and_then(|file| {
            file.validate()?;
            install(&file)?;
            acp.file = file;
            Ok(())
        });
        acp.problem = result.err();
        result
    }
}
