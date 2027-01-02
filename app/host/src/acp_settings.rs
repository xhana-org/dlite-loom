//! `acp.json`: the agents the user has in use and how each starts. It is read and changed here alone; the
//! rules of its content are `loom_policy`'s, and every subscriber of the store hears each change.

use crate::{Core, agent_catalog};
use loom_policy::{AcpEntry, AcpFile};
use loom_storage_io::Record;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::BTreeMap;

/// Sets the agents up as `file` says, over what the app and the registry have on each.
pub(crate) fn install(core: &Core, file: &AcpFile) -> Result<(), &'static str> {
    core.agents.runtime().configure(&agent_catalog::adapters(core), file.setups())
}

pub(crate) fn load(core: &Core) {
    // A file that is broken from the start leaves the agents of a new one.
    let _ = loom_policy::store().with_acp(|file| install(core, file));
    reload(core);
}

pub(crate) fn reload(core: &Core) {
    let file = core.data().access(Record::AcpSettings, local_files::read_app_json);
    let _ = loom_policy::store().load_acp(file, |file| install(core, file));
}

fn edit(core: &Core, change: impl FnOnce(&mut BTreeMap<String, AcpEntry>) -> Result<(), &'static str>) -> Result<(), &'static str> {
    loom_policy::store().edit_acp(change,
        |expected, next| core.data().access(Record::AcpSettings, |path| local_files::write_unchanged_json(path, expected, next)),
        |file| install(core, file))
}

/// `agent`'s entry. One it has none of gets one that leaves the agent off.
fn entry<'a>(agents: &'a mut BTreeMap<String, AcpEntry>, agent: &str) -> &'a mut AcpEntry {
    agents.entry(agent.to_owned()).or_insert_with(|| AcpEntry { enabled: false, ..AcpEntry::default() })
}

/// What the screens change of an agent; what is left out stays.
#[derive(Deserialize)]
pub(crate) struct Change {
    agent: String,
    enabled: Option<bool>,
    mode: Option<String>,
}

pub(crate) fn set(core: &Core, change: Change) -> Result<(), &'static str> {
    if !core.agents.providers().iter().any(|p| p.key == change.agent) {
        return Err("choice");
    }
    edit(core, |agents| {
        let entry = entry(agents, &change.agent);
        entry.enabled = change.enabled.unwrap_or(entry.enabled);
        entry.mode = change.mode.or(entry.mode.take());
        Ok(())
    })
}

pub(crate) fn set_launch_switch(core: &Core, agent: &str, name: &str, enabled: bool) -> Result<(), &'static str> {
    edit(core, |agents| {
        entry(agents, agent).args = Some(core.agents.runtime().switch_edit(agent, name, enabled)?);
        Ok(())
    })
}

/// Puts the registry's agent `key` in use. `unknown` when it is not listed.
pub(crate) fn add(core: &Core, key: String) -> Result<String, Value> {
    if !agent_catalog::adapters(core).iter().any(|a| a.key == key) {
        return Err(json!("unknown"));
    }
    put(core, key, AcpEntry::default())
}

/// Puts the agent that `line` starts in use, known by its program's name. `program` when this
/// computer has no such program.
pub(crate) fn add_line(core: &Core, line: &str) -> Result<String, Value> {
    let mut words = words(line).into_iter();
    let program = words.next().ok_or_else(|| json!("program"))?;
    if acp_runtime::find(&program, &core.agents.runtime().path()).is_none() {
        return Err(json!("program"));
    }
    let name = std::path::Path::new(&program).file_stem().and_then(|n| n.to_str()).ok_or_else(|| json!("program"))?.to_owned();
    // It is the first part of model keys (`/`) and account keys (`:`).
    let key: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || "-_.".contains(c) { c.to_ascii_lowercase() } else { '-' }).collect();
    let name = Some(name).filter(|name| *name != key);
    put(core, key, AcpEntry { name, command: Some(program), args: Some(words.collect()), ..AcpEntry::default() })
}

/// `choice` when the app has such an agent already.
fn put(core: &Core, key: String, entry: AcpEntry) -> Result<String, Value> {
    if core.agents.providers().iter().any(|p| p.key == key) {
        return Err(json!("choice"));
    }
    edit(core, |agents| { agents.insert(key.clone(), entry); Ok(()) }).map_err(|e| json!(e))?;
    Ok(key)
}

/// Takes an agent the user added away with its entry; a session on it goes on until its agent ends.
pub(crate) fn remove(core: &Core, key: &str) -> Result<(), &'static str> {
    if !core.agents.providers().iter().any(|p| p.key == key && p.custom) {
        return Err("choice");
    }
    edit(core, |agents| { agents.remove(key); Ok(()) })
}

/// A command line as its words: spaces part them, double quotes keep them together.
fn words(line: &str) -> Vec<String> {
    let (mut words, mut word, mut quoted) = (Vec::new(), None::<String>, false);
    for c in line.chars() {
        match c {
            '"' => { quoted = !quoted; word.get_or_insert_default(); }
            c if c.is_whitespace() && !quoted => words.extend(word.take()),
            c => word.get_or_insert_default().push(c),
        }
    }
    words.extend(word);
    words
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_command_line_is_read_as_its_words() {
        assert_eq!(words("  omp   acp "), ["omp", "acp"]);
        assert_eq!(words(r#""C:\My Tools\a.exe" --x "" b"#), [r"C:\My Tools\a.exe", "--x", "", "b"]);
        assert!(words("  ").is_empty());
    }

    #[test]
    fn an_agent_with_no_entry_gets_one_that_leaves_it_off() {
        let mut agents = BTreeMap::new();
        entry(&mut agents, "goose").mode = Some("auto".into());
        assert!(!agents["goose"].enabled);
        agents.insert("claude".into(), AcpEntry::default());
        assert!(entry(&mut agents, "claude").enabled);
    }
}
