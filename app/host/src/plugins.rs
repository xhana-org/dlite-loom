//! Wires plugins: their folders and what the user knows of them, and what their scripts go by.
use crate::{Core, pins};
use loom_agent_session::Party;
use loom_contract::{Access, Scope};
use loom_plugins::{At, Manifest, Placed, Shelf, State, World};
use loom_storage_io::{AppData, Record};
use serde_json::json;
use std::collections::BTreeSet;
use std::sync::Weak;

type Known = BTreeSet<String>;
pub(crate) type Scripts = loom_plugins::Scripts<script_process::ScriptProcess>;

pub(crate) fn shelf(data: &AppData) -> Shelf {
    Shelf::new(data.plugins(), |text| local_files::decode_project(text, loom_plugins::VERSION, Manifest::open))
}

/// The plugins the user was told of and let run.
fn known(data: &AppData) -> Known {
    data.access(Record::KnownPlugins, local_files::read_app_json).unwrap_or_default()
}

fn know(data: &AppData, name: &str) -> Result<(), &'static str> {
    data.access(Record::KnownPlugins, |path| local_files::update_app_json(path, |kept: &mut Known| { kept.insert(name.to_owned()); }))
}

/// Installs the plugins the app comes with, each one time.
pub(crate) fn install(data: &AppData) -> Result<(), &'static str> {
    data.access(Record::BundledPlugins, |path| {
        let mut given: Known = local_files::read_app_json(path)?;
        let before = given.clone();
        let installed = loom_plugins::install(&shelf(data), &mut given, |name| know(data, name));
        if given != before {
            local_files::write_app_json(path, &given)?;
        }
        installed
    })
}

/// Forgets the plugins whose folders are gone: put back, they are new again.
pub(crate) fn forget_removed(data: &AppData) -> Result<(), &'static str> {
    let shelf = shelf(data);
    if !known(data).iter().any(|name| shelf.removed(name)) {
        return Ok(());
    }
    data.access(Record::KnownPlugins, |path| local_files::update_app_json(path, |kept: &mut Known| kept.retain(|name| !shelf.removed(name))))
}

/// What agents are told of the plugins on this computer.
pub(crate) fn offers(data: &AppData) -> Vec<skill_bake::Offer> {
    let known = known(data);
    shelf(data).guides().into_iter().map(|guide| skill_bake::Offer {
        known: known.contains(&guide.name),
        guide: guide.words.and_then(|words| serde_json::from_value::<skill_bake::Guide>(words).map_err(|_| "FORMAT")).and_then(skill_bake::Guide::open),
        name: guide.name,
        data: guide.data,
        has_view: guide.has_view,
    }).collect()
}

/// The data files of `plugin` as the session on `tab` has them.
pub(crate) fn copies(data: &AppData, tab: &str, plugin: &str) -> Vec<(String, std::path::PathBuf)> {
    let at = At { session: Some(tab.to_owned()), workspace: pins::workspace_of(data, tab) };
    shelf(data).copies(plugin, &at).into_iter().map(|copy| (copy.file, copy.path)).collect()
}

/// The scripts, and what they go by: read of the app as it is when they ask.
pub(crate) fn scripts(data: &AppData, core: &Weak<Core>) -> Scripts {
    let own = AppData(data.0.clone());
    let [placed, owner, identity, changed, answer] = std::array::from_fn(|_| core.clone());
    loom_plugins::Scripts::new(shelf(data), script_process::ScriptProcess, World {
        known: Box::new(move || known(&own)),
        placed: Box::new(move || placed.upgrade().and_then(|core| pins::placed_for_scripts(&core).ok()).unwrap_or_else(Placed::default)),
        owner: Box::new(move |name| pins::owner(&owner.upgrade()?.data(), name)),
        identity: Box::new(move || {
            let credential = loom_remote::secret::<32>().ok()?;
            let env = identity.upgrade()?.agents.runtime().xhana_env(&credential);
            Some((credential, env))
        }),
        // Tells every client that may run plugins how one stands.
        changed: Box::new(move |name| if let Some(core) = changed.upgrade() {
            core.publish("plugin-state", Access::Device(Scope::Manage), json!({ "name": name, "state": core.scripts.state(name) }));
        }),
        answer: Box::new(move |name, to, said| if let Some(core) = answer.upgrade() {
            let _ = core.agents.respond(&Party::Plugin(name.to_owned()), to, said, Vec::new());
        }),
    })
}

/// A plugin's folder came, went or says otherwise: seats read their documents as they now are, the screens
/// show the pins there now are, and the scripts follow.
pub(crate) fn changed(core: &Core) {
    let _ = forget_removed(&core.data());
    core.presets.refresh();
    pins::reread(core);
    core.scripts.soon();
}

/// The user lets the plugin run: they know of it from here on, and what ended or was stopped starts again.
pub(crate) fn run(core: &Core, name: &str) -> Result<State, &'static str> {
    let data = core.data();
    if shelf(&data).removed(name) { return Err("PLUGIN_MISSING"); }
    if !known(&data).contains(name) {
        know(&data, name)?;
        core.presets.refresh();
    }
    Ok(core.scripts.resume(name))
}
