//! Wires the record of pinned views to the sessions: what `loom_workspace::Pins` says of one goes to the
//! screens and to the seat that reads it.
use crate::Core;
use loom_contract::{Access, Scope as Level};
use loom_storage_io::{AppData, Record, Revision};
use loom_plugins::Placed;
use loom_workspace::{Audience, Here, Layout, Pin, Pins, Scope, Side};
use serde_json::json;

fn layout(data: &AppData) -> Result<Layout, &'static str> {
    Ok(data.access(Record::Workspaces, local_files::read_app_json::<Layout>)?.normalized())
}

/// The record; before any was kept, the bundled plugin for the role that talks to the user.
fn kept(data: &AppData) -> Result<Pins, &'static str> {
    let kept: Option<Pins> = data.access(Record::Pins, local_files::read_app_json)?;
    Ok(kept.unwrap_or_else(|| Pins(vec![Pin::plugin("next-task", Side::Composer, Audience { scope: Scope::All, role: Some("roles.orchestrator".into()) }, true)])))
}

/// Whether the pin's plugin was deleted.
fn gone(data: &AppData, pin: &Pin) -> bool {
    pin.name().is_some_and(|name| crate::plugins::shelf(data).removed(name))
}

/// The record without the pins of deleted plugins, which are nowhere, and those with their places in it: the
/// record keeps them for when the plugin is installed again.
fn present(data: &AppData) -> Result<(Pins, Vec<(usize, Pin)>), &'static str> {
    let (away, here): (Vec<_>, Vec<_>) = kept(data)?.0.into_iter().enumerate().partition(|(_, pin)| gone(data, pin));
    Ok((Pins(here.into_iter().map(|(_, pin)| pin).collect()), away))
}

/// The plugins shown to the seat of `role` on `tab`.
pub(crate) fn placed(data: &AppData, tab: &str, role: &str) -> skill_bake::Placed {
    let (Ok(layout), Ok((pins, _))) = (layout(data), present(data)) else { return Default::default() };
    layout.here(tab).map(|here| {
        let here = Here { role: Some(role), ..here };
        skill_bake::Placed { on: pins.plugins(here), given: pins.given(here) }
    }).unwrap_or_default()
}

/// The workspace tab `tab` is in.
pub(crate) fn workspace_of(data: &AppData, tab: &str) -> Option<String> {
    layout(data).ok()?.here(tab).map(|here| here.workspace.to_owned())
}

/// Where plugins are placed now, for their scripts to run by.
pub(crate) fn placed_for_scripts(core: &Core) -> Result<Placed, &'static str> {
    let data = core.data();
    let (layout, (pins, _)) = (layout(&data)?, present(&data)?);
    let tabs: Vec<String> = layout.agent_tabs().map(str::to_owned).collect();
    let sessions = core.agents.session_identities(&tabs);
    let role_of = |tab: &str| sessions.get(tab).map(|session| session.seat.as_ref().map(|seat| seat.role.clone()));
    Ok(Placed { on: pins.on(), open: pins.open(&layout, role_of) })
}

/// The session that owns plugin `name`.
pub(crate) fn owner(data: &AppData, name: &str) -> Option<String> {
    present(data).ok()?.0.owner(&layout(data).ok()?, name).map(str::to_owned)
}

pub(crate) fn read(core: &Core) -> Result<(u64, Pins), &'static str> {
    core.pins.read(|| present(&core.data()).map(|(pins, _)| pins))
}

/// A plugin was deleted or installed, so other pins are present: the screens read them again.
pub(crate) fn reread(core: &Core) {
    if let Ok(revision) = core.pins.change(|| Ok(())) {
        core.publish("pins-changed", Access::Device(Level::View), json!(revision));
    }
}

/// The present pins before and after a change, and what the change answered.
struct Edited<T> {
    revision: u64,
    layout: Layout,
    before: Pins,
    after: Pins,
    answer: T,
}

/// Changes the record, on version `on` when one is named. The outer error is the record's, which cannot be
/// read or kept; the inner one is `change`'s own, which leaves the record as it is.
fn edit<T, E>(data: &AppData, record: &Revision, on: Option<u64>, change: impl FnOnce(&Layout, &mut Pins) -> Result<T, E>) -> Result<Result<Edited<T>, E>, &'static str> {
    let layout = layout(data)?;
    let mut answer = None;
    let mut both = (Pins::default(), Pins::default());
    let write = || {
        let (before, away) = present(data)?;
        let mut after = before.clone();
        let refused = answer.insert(change(&layout, &mut after)).is_err();
        if refused {
            return Err("REFUSED");
        }
        // A caller may still name a plugin deleted since it read: its pins in `away` are the ones to keep.
        after.0.retain(|pin| !away.iter().any(|(_, gone)| gone.name() == pin.name() && pin.name().is_some()));
        let mut whole = after.clone();
        for (at, pin) in away {
            whole.0.insert(at.min(whole.0.len()), pin);
        }
        data.access(Record::Pins, |path| local_files::write_app_json(path, &whole))?;
        both = (before, after);
        Ok(())
    };
    let kept = match on {
        Some(on) => record.commit(on, write),
        None => record.change(write),
    };
    match (kept, answer) {
        (_, Some(Err(refused))) => Ok(Err(refused)),
        (Ok(revision), Some(Ok(answer))) => Ok(Ok(Edited { revision, layout, before: both.0, after: both.1, answer })),
        (Err(failed), _) => Err(failed),
        (Ok(_), None) => Err("WRITE"),
    }
}

/// Changes the record (`edit`), tells the screens, and has each seat that shows other plugins by it read its
/// documents again. Answers the new version with what `change` did.
pub(crate) fn change<T, E>(core: &Core, on: Option<u64>, change: impl FnOnce(&Layout, &mut Pins) -> Result<T, E>) -> Result<Result<(u64, T), E>, &'static str> {
    let edited = match edit(&core.data(), &core.pins, on, change)? {
        Ok(edited) => edited,
        Err(refused) => return Ok(Err(refused)),
    };
    core.publish("pins-changed", Access::Device(Level::View), json!(edited.revision));
    for (tab, _, role) in core.agents.seated() {
        let Some(here) = edited.layout.here(&tab) else { continue };
        let here = Here { role: Some(&role), ..here };
        let (before, after) = (edited.before.plugins(here), edited.after.plugins(here));
        if before != after {
            core.agents.reread_by(&tab);
        }
    }
    core.scripts.soon();
    Ok(Ok((edited.revision, edited.answer)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_record_that_cannot_be_read_is_told_apart_from_a_refusal() {
        let dir = tempfile::tempdir().unwrap();
        let (data, record) = (AppData(dir.path().to_path_buf()), Revision::default());
        std::fs::create_dir_all(data.plugins().join("next-task")).unwrap();
        let write = |text: &str| std::fs::write(dir.path().join("pins.json"), text).unwrap();
        let edit = |change: Result<(), &'static str>| edit(&data, &record, None, |_, _| change).map(|edited| edited.map(|edited| edited.after.0.len()));
        assert_eq!(edit(Err("no seat")), Ok(Err("no seat")));
        assert!(!dir.path().join("pins.json").exists(), "refused, nothing is written");
        assert_eq!(edit(Ok(())), Ok(Ok(1)), "the first is the bundled plugin's");
        write("[{}]");
        assert_eq!(edit(Err("no seat")), Err("FORMAT"), "and is not what the change would say");
        assert_eq!(std::fs::read_to_string(dir.path().join("pins.json")).unwrap(), "[{}]", "nor is it written over");
    }

    #[test]
    fn a_deleted_plugins_pin_is_nowhere_and_comes_back_with_it() {
        let dir = tempfile::tempdir().unwrap();
        let (data, record) = (AppData(dir.path().to_path_buf()), Revision::default());
        let folder = |name: &str| data.plugins().join(name);
        let pin = |name: &str| Pin::plugin(name, Side::Header, Audience { scope: Scope::All, role: None }, true);
        let names = || present(&data).unwrap().0.0.iter().map(|p| p.name().unwrap().to_owned()).collect::<Vec<_>>();
        for name in ["a", "b", "c"] { std::fs::create_dir_all(folder(name)).unwrap(); }
        let save = |pins: Vec<Pin>| edit(&data, &record, None, |_, now| { now.0 = pins; Ok::<_, ()>(()) }).unwrap().unwrap();
        save(vec![pin("a"), pin("b")]);
        std::fs::remove_dir(folder("a")).unwrap();
        assert_eq!(names(), ["b"]);
        // The screens save what they were told of, and the deleted one's place is kept.
        save(vec![pin("b"), pin("c")]);
        assert_eq!(names(), ["b", "c"]);
        std::fs::create_dir(folder("a")).unwrap();
        assert_eq!(names(), ["a", "b", "c"]);
    }
}
