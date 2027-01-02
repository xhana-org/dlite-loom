//! What the app keeps of the ACP registry, in one file: the agents it can connect to besides the
//! built-in ones, the ones the user connected, and the icon of each. The registry is read on the
//! first start and when the user asks for it again; the rest of it is dropped on the spot, and the
//! file is read where it is needed, not held.

use crate::{Core, commands};
use acp_registry::{Entry, Launch, Registry};
use loom_contract::{Access, Scope};
use loom_storage_io::Record;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use tokio::task::JoinSet;

/// An agent and the command line that starts it.
#[derive(Clone, Serialize, Deserialize)]
struct Listed {
    key: String,
    name: String,
    command: Vec<String>,
    env: Vec<(String, String)>,
    /// The programs it goes by where the user has installed it.
    #[serde(default)]
    programs: Vec<String>,
    /// Where to get it, for one that nothing fetches: it starts only once it is installed.
    #[serde(default)]
    page: Option<String>,
    /// The user typed its command line; the registry has no say in it.
    #[serde(default)]
    typed: bool,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Catalog {
    listed: Vec<Listed>,
    added: Vec<Listed>,
    /// SVG by agent key.
    icons: BTreeMap<String, String>,
}

/// An entry's key here: its id, where the app has no other for it.
fn key(entry: &Entry) -> &str {
    acp_runtime::KEYS.iter().find(|(id, _)| *id == entry.id).map_or(entry.id.as_str(), |(_, key)| key)
}

impl Listed {
    /// None: it neither can be fetched nor has a download for this system.
    fn of(entry: &Entry) -> Option<Self> {
        let (Launch { command, env }, page) = match &entry.launch {
            Some(launch) => (launch.clone(), None),
            None => (entry.download.clone()?, Some(entry.page.clone()?)),
        };
        let programs = if page.is_some() { command.first().cloned().into_iter().collect() } else { Vec::new() };
        Some(Self { key: key(entry).to_owned(), name: entry.name.clone(), command, env, programs, page, typed: false })
    }

    fn adapter(self) -> acp_runtime::Adapter {
        acp_runtime::Adapter::custom(self.key, self.name, self.command, self.env)
    }
}

fn read(core: &Core) -> Catalog {
    core.data().access(Record::AgentCatalog, local_files::read_app_json).unwrap_or_default()
}

fn change(core: &Core, edit: impl FnOnce(&mut Catalog)) -> Result<(), Value> {
    core.data().access(Record::AgentCatalog, |path| local_files::update_app_json(path, edit)).map_err(|e| json!(e))?;
    loom_policy::store().with_acp(|settings| install(core, settings)).map_err(|e| json!(e))?;
    commands::agents_changed(core);
    core.publish("agent-catalog-changed", Access::Device(Scope::View), Value::Null);
    Ok(())
}

fn install(core: &Core, settings: &loom_policy::AcpFile) -> Result<(), &'static str> {
    core.agents.runtime().configure(read(core).added.into_iter().map(Listed::adapter), settings.launches())
}

/// The catalog remains available when the local settings file is malformed at startup.
pub(crate) fn load(core: &Core) {
    core.agents.runtime().set_custom(read(core).added.into_iter().map(Listed::adapter));
    reload(core);
}

pub(crate) fn set_launch_switch(core: &Core, key: &str, name: &str, enabled: bool) -> Result<(), &'static str> {
    loom_policy::store().edit_acp_launch(key,
        || core.agents.runtime().switch_edit(key, name, enabled),
        |expected, next| core.data().access(Record::AcpSettings, |path| local_files::write_unchanged_json(path, expected, next)),
        |settings| install(core, settings),
    )?;
    commands::agents_changed(core);
    Ok(())
}

pub(crate) fn reload(core: &Core) {
    let file = core.data().access(Record::AcpSettings, local_files::read_app_json);
    let _ = loom_policy::store().load_acp(file, |settings| install(core, settings));
    core.publish("settings-changed", Access::Device(Scope::View), json!(loom_policy::store().view()));
}

/// What a screen needs of it: the icons, and the agents not connected yet with what each takes.
/// `here`: installed on this computer already. `page`: nothing fetches it, so it is got there.
pub(crate) fn view(core: &Core) -> Value {
    let Catalog { listed, added, icons } = read(core);
    let path = core.agents.runtime().path();
    let listed: Vec<_> = listed.into_iter().filter(|a| added.iter().all(|b| b.key != a.key)).map(|a| json!({
        "key": a.key, "name": a.name, "page": a.page,
        "here": a.programs.iter().any(|program| acp_runtime::find(program, &path).is_some()),
        "need": a.command.first().and_then(|program| acp_runtime::need(program, &path)).map(commands::need),
    })).collect();
    json!({ "icons": icons, "listed": listed })
}

/// Reads the registry on the first start alone: until it was read once nothing is listed.
pub(crate) async fn first(core: &Core) {
    if read(core).listed.is_empty() {
        let _ = refresh(core).await;
    }
}

/// Reads the registry again: what it lists, how the added ones start, and the icons. An icon that
/// could not be read stays as it was.
pub(crate) async fn refresh(core: &Core) -> Result<(), Value> {
    let registry = Registry::new().ok_or_else(|| json!("registry"))?;
    let entries = registry.entries().await.ok_or_else(|| json!("registry"))?;
    let builtin = acp_runtime::builtin();
    // One may be listed once more, under an older id: the same program, or the key of another.
    let known = |entry: &Entry| acp_runtime::KEYS.iter().any(|(_, key)| *key == entry.id) || builtin.iter().any(|a| a.registry == Some(&entry.id) || a.key == entry.id
        || entry.launch.is_none() && entry.download.as_ref().is_some_and(|d| d.command.first() == a.command.first()));
    let mut listed = Vec::new();
    let (mut icons, mut programs) = (JoinSet::new(), JoinSet::new());
    let mut icon = |key: &str, url: &Option<String>| {
        if let Some(url) = url.clone() {
            let (registry, key) = (registry.clone(), key.to_owned());
            icons.spawn(async move { registry.icon(&url).await.map(|svg| (key, svg)) });
        }
    };
    for entry in &entries {
        if let Some(own) = builtin.iter().find(|a| a.registry == Some(&entry.id)) {
            icon(&own.key, &entry.icon);
        } else if !known(entry) && let Some(agent) = Listed::of(entry) {
            icon(&agent.key, &entry.icon);
            if let Some(launch) = entry.launch.clone() {
                let (registry, key) = (registry.clone(), agent.key.clone());
                programs.spawn(async move { (key, registry.programs(&launch).await) });
            }
            listed.push(agent);
        }
    }
    let icons: Vec<_> = icons.join_all().await.into_iter().flatten().collect();
    for (key, names) in programs.join_all().await {
        if let Some(agent) = listed.iter_mut().find(|a| a.key == key) {
            agent.programs = names;
        }
    }
    change(core, |catalog| {
        for agent in catalog.added.iter_mut().filter(|a| !a.typed) {
            if let Some(now) = listed.iter().find(|a| a.key == agent.key) {
                *agent = now.clone();
            }
        }
        catalog.listed = listed;
        catalog.icons.extend(icons);
    })
}

/// Connects to the listed agent `key` from now on. `choice` when the app has it already, `unknown`
/// when it is not listed.
pub(crate) fn add(core: &Core, key: &str) -> Result<String, Value> {
    let agent = read(core).listed.into_iter().find(|a| a.key == key).ok_or_else(|| json!("unknown"))?;
    keep(core, agent)
}

/// Connects to the agent that `line` starts, known by its program's name. `program` when this
/// computer has no such program.
pub(crate) fn add_line(core: &Core, line: &str) -> Result<String, Value> {
    let command = words(line);
    let program = command.first().ok_or_else(|| json!("program"))?;
    if acp_runtime::find(program, &core.agents.runtime().path()).is_none() {
        return Err(json!("program"));
    }
    let name = std::path::Path::new(program).file_stem().and_then(|n| n.to_str()).ok_or_else(|| json!("program"))?.to_owned();
    // It is the first part of model keys (`/`) and account keys (`:`).
    let key: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || "-_.".contains(c) { c.to_ascii_lowercase() } else { '-' }).collect();
    keep(core, Listed { key, name, command, env: Vec::new(), programs: Vec::new(), page: None, typed: true })
}

fn keep(core: &Core, agent: Listed) -> Result<String, Value> {
    if core.agents.providers().iter().any(|p| p.key == agent.key) {
        return Err(json!("choice"));
    }
    let key = agent.key.clone();
    change(core, |catalog| {
        catalog.added.retain(|a| a.key != agent.key);
        catalog.added.push(agent);
    })?;
    Ok(key)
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

/// Takes an added agent off; a session on it goes on until its agent ends.
pub(crate) fn remove(core: &Core, key: &str) -> Result<(), Value> {
    if !core.agents.providers().iter().any(|p| p.key == key && p.custom) {
        return Err(json!("choice"));
    }
    change(core, |catalog| catalog.added.retain(|a| a.key != key))
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_command_line_is_read_as_its_words() {
        assert_eq!(super::words("  omp   acp "), ["omp", "acp"]);
        assert_eq!(super::words(r#""C:\My Tools\a.exe" --x "" b"#), [r"C:\My Tools\a.exe", "--x", "", "b"]);
        assert!(super::words("  ").is_empty());
    }
}
