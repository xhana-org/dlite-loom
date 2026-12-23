//! Wires the record of pinned views to the sessions: what `loom_workspace::Pins` says of one goes to the
//! screens and to the seat that reads it.
use crate::Core;
use loom_contract::{Access, Scope as Level};
use loom_storage_io::{AppData, Record};
use loom_workspace::{Audience, Here, Layout, Pin, Pins, Scope, Side};
use serde_json::json;

fn layout(data: &AppData) -> Result<Layout, &'static str> {
    Ok(data.access(Record::Workspaces, loom_file::read_app_json::<Layout>)?.normalized())
}

/// The record; before any was kept, the bundled plugin for the role that talks to the user.
fn kept(data: &AppData) -> Result<Pins, &'static str> {
    let kept: Option<Pins> = data.access(Record::Pins, loom_file::read_app_json)?;
    Ok(kept.unwrap_or_else(|| Pins(vec![Pin::plugin("next-task", Side::Composer, Audience { scope: Scope::All, role: Some("roles.orchestrator".into()) }, true)])))
}

/// The plugins shown to the seat of `role` on `tab`.
pub(crate) fn placed(data: &AppData, tab: &str, role: &str) -> Vec<String> {
    let (Ok(layout), Ok(pins)) = (layout(data), kept(data)) else { return Vec::new() };
    layout.here(tab).map(|here| pins.plugins(Here { role: Some(role), ..here })).unwrap_or_default()
}

pub(crate) fn read(core: &Core) -> Result<(u64, Pins), &'static str> {
    core.pins.read(|| kept(&core.data()))
}

/// Changes the record, on version `on` when one is named, tells the screens, and has each seat it is
/// another for read its documents again. `Err("SAME")` from `change` leaves it as it is.
pub(crate) fn change(core: &Core, on: Option<u64>, change: impl FnOnce(&Layout, &mut Pins) -> Result<(), &'static str>) -> Result<u64, &'static str> {
    let data = core.data();
    let layout = layout(&data)?;
    let mut both = None;
    let write = || {
        let before = kept(&data)?;
        let mut after = before.clone();
        change(&layout, &mut after)?;
        data.access(Record::Pins, |path| loom_file::write_app_json(path, &after))?;
        both = Some((before, after));
        Ok(())
    };
    let revision = match on {
        Some(on) => core.pins.commit(on, write),
        None => core.pins.change(write),
    }?;
    core.publish("pins-changed", Access::Device(Level::View), json!(revision));
    let Some((before, after)) = both else { return Ok(revision) };
    for (tab, loom, role) in core.agents.seated() {
        let Some(here) = layout.here(&tab) else { continue };
        let here = Here { role: Some(&role), ..here };
        let (before, after) = (before.plugins(here), after.plugins(here));
        if before != after {
            core.agents.reread_by(&tab, &core.looms.rebaked(&loom, &role, before, after));
        }
    }
    Ok(revision)
}
