//! What the app keeps of the ACP registry, in one file: the agents it lists besides the built-in ones,
//! how each starts, and the icon of each. Which of them are in use is `acp.json`'s (`acp_settings`). The
//! registry is read on the first start and when the user asks for it again; the rest of it is dropped on
//! the spot, and the file is read where it is needed, not held.

use crate::{Core, acp_settings, commands};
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
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Catalog {
    listed: Vec<Listed>,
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
        Some(Self { key: key(entry).to_owned(), name: entry.name.clone(), command, env, programs, page })
    }

    fn adapter(self) -> acp_runtime::Adapter {
        acp_runtime::Adapter::custom(self.key, self.name, self.command, self.env)
    }
}

fn read(core: &Core) -> Catalog {
    core.data().access(Record::AgentCatalog, local_files::read_app_json).unwrap_or_default()
}

/// How each agent the registry lists starts.
pub(crate) fn adapters(core: &Core) -> Vec<acp_runtime::Adapter> {
    read(core).listed.into_iter().map(Listed::adapter).collect()
}

/// What a screen needs of it: the icons, and the agents it lists, added or not, with what each takes.
/// `here`: installed on this computer already. `page`: nothing fetches it, so it is got there.
pub(crate) fn view(core: &Core) -> Value {
    let Catalog { listed, icons } = read(core);
    let path = core.agents.runtime().path();
    let listed: Vec<_> = listed.into_iter().map(|a| json!({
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

/// Reads the registry again: what it lists, how each starts, and the icons. An icon that could not be
/// read stays as it was, and so does an agent the user added that it lists no more.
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
    core.data().access(Record::AgentCatalog, |path| local_files::update_app_json(path, |catalog: &mut Catalog| {
        let gone = std::mem::take(&mut catalog.listed).into_iter()
            .filter(|a| listed.iter().all(|now| now.key != a.key) && loom_policy::store().with_acp(|file| file.names(&a.key)));
        catalog.listed = gone.collect();
        catalog.listed.extend(listed);
        catalog.icons.extend(icons);
    })).map_err(|e| json!(e))?;
    loom_policy::store().with_acp(|file| acp_settings::install(core, file)).map_err(|e| json!(e))?;
    commands::agents_changed(core);
    core.publish("agent-catalog-changed", Access::Device(Scope::View), Value::Null);
    Ok(())
}
