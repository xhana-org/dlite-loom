//! What the app keeps of the ACP registry, in one file: the agents that can be added from it, the
//! ones the user added, and the icon of every agent the app lists. The registry is read on the
//! first start and when the user asks for it again; the rest of it is dropped on the spot, and the
//! file is read where it is needed, not held.

use crate::{Core, commands};
use acp_registry::{Entry, Registry};
use loom_contract::{Access, Scope};
use loom_storage_io::Record;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;

/// An agent of the registry that `npx` or `uvx` starts: its id there is its key here.
#[derive(Clone, Serialize, Deserialize)]
struct Listed {
    key: String,
    name: String,
    icon: Option<String>,
    command: Vec<String>,
    env: Vec<(String, String)>,
}

#[derive(Default, Serialize, Deserialize)]
struct Catalog {
    addable: Vec<Listed>,
    added: Vec<Listed>,
    /// SVG by agent key.
    icons: BTreeMap<String, String>,
}

impl Listed {
    fn of(entry: &Entry) -> Option<Self> {
        let launch = entry.launch.clone()?;
        Some(Self { key: entry.id.clone(), name: entry.name.clone(), icon: entry.icon.clone(), command: launch.command, env: launch.env })
    }

    fn adapter(self) -> acp_runtime::Adapter {
        acp_runtime::Adapter { key: self.key, name: self.name, command: self.command, env: self.env, registry: None, install: None, updates: false, rules: None, accounts: None, on: true, quota: false }
    }
}

fn read(core: &Core) -> Catalog {
    core.data().access(Record::AgentCatalog, local_files::read_app_json).unwrap_or_default()
}

fn change(core: &Core, edit: impl FnOnce(&mut Catalog)) -> Result<(), Value> {
    core.data().access(Record::AgentCatalog, |path| local_files::update_app_json(path, edit)).map_err(|e| json!(e))?;
    load(core);
    commands::agents_changed(core);
    core.publish("agent-catalog-changed", Access::Device(Scope::View), Value::Null);
    Ok(())
}

/// The runtime starts the added agents next to the built-in ones.
pub(crate) fn load(core: &Core) {
    core.agents.runtime().set_custom(read(core).added.into_iter().map(Listed::adapter));
}

/// What a screen needs of it: the icons, and the names that can be added.
pub(crate) fn view(core: &Core) -> Value {
    let Catalog { addable, added, icons } = read(core);
    let names: Vec<_> = addable.iter().filter(|a| added.iter().all(|b| b.key != a.key)).map(|a| &a.name).collect();
    json!({ "icons": icons, "addable": names })
}

/// Reads the registry on the first start alone: until it was read once there are no icons.
pub(crate) async fn first(core: &Core) {
    if read(core).icons.is_empty() {
        let _ = refresh(core).await;
    }
}

/// Reads the registry again: what can be added, how the added ones start, and the icons. An icon
/// that could not be read stays as it was.
pub(crate) async fn refresh(core: &Core) -> Result<(), Value> {
    let registry = Registry::new().ok_or_else(|| json!("registry"))?;
    let entries = registry.entries().await.ok_or_else(|| json!("registry"))?;
    let builtin = acp_runtime::builtin();
    let added = read(core).added;
    let wanted = builtin.iter().filter_map(|a| Some((a.key.as_str(), a.registry?)))
        .chain(added.iter().map(|a| (a.key.as_str(), a.key.as_str())));
    let mut icons = BTreeMap::new();
    for (key, id) in wanted {
        let Some(url) = entries.iter().find(|e| e.id == id).and_then(|e| e.icon.as_ref()) else { continue };
        if let Some(svg) = registry.icon(url).await {
            icons.insert(key.to_owned(), svg);
        }
    }
    let addable: Vec<_> = entries.iter().filter(|e| builtin.iter().all(|a| a.registry != Some(&e.id) && a.key != e.id)).filter_map(Listed::of).collect();
    change(core, |catalog| {
        for agent in &mut catalog.added {
            if let Some(now) = addable.iter().find(|a| a.key == agent.key) {
                *agent = now.clone();
            }
        }
        catalog.addable = addable;
        catalog.icons.extend(icons);
    })
}

/// Adds the agent of that name or id, in any case: resolves to its key. `choice` when the app has
/// it already, `unknown` when the registry lists none.
pub(crate) async fn add(core: &Core, name: &str) -> Result<String, Value> {
    let name = name.trim();
    let is = |key: &str, other: &str| key.eq_ignore_ascii_case(name) || other.eq_ignore_ascii_case(name);
    if core.agents.providers().iter().any(|p| is(&p.key, &p.name)) {
        return Err(json!("choice"));
    }
    if read(core).addable.is_empty() {
        refresh(core).await?;
    }
    let agent = read(core).addable.into_iter().find(|a| is(&a.key, &a.name)).ok_or_else(|| json!("unknown"))?;
    let icon = match (Registry::new(), &agent.icon) {
        (Some(registry), Some(url)) => registry.icon(url).await,
        _ => None,
    };
    let key = agent.key.clone();
    change(core, |catalog| {
        catalog.icons.extend(icon.map(|svg| (agent.key.clone(), svg)));
        catalog.added.retain(|a| a.key != agent.key);
        catalog.added.push(agent);
    })?;
    Ok(key)
}

/// Takes an added agent off the list; a session on it goes on until its agent ends.
pub(crate) fn remove(core: &Core, key: &str) -> Result<(), Value> {
    change(core, |catalog| {
        let had = catalog.added.len();
        catalog.added.retain(|a| a.key != key);
        if catalog.added.len() < had {
            catalog.icons.remove(key);
        }
    })
}
