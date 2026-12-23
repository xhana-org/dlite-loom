//! Wires the record of pinned views to the sessions: what `loom_workspace::Pins` says of one goes to the
//! screens and to the seat that reads it.
use crate::Core;
use loom_contract::{Access, Scope as Level};
use loom_storage_io::{AppData, Record, Revision};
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

/// The record before and after a change, and what the change answered.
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
        let before = kept(data)?;
        let mut after = before.clone();
        let refused = answer.insert(change(&layout, &mut after)).is_err();
        if refused {
            return Err("REFUSED");
        }
        data.access(Record::Pins, |path| loom_file::write_app_json(path, &after))?;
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
    for (tab, loom, role) in core.agents.seated() {
        let Some(here) = edited.layout.here(&tab) else { continue };
        let here = Here { role: Some(&role), ..here };
        let (before, after) = (edited.before.plugins(here), edited.after.plugins(here));
        if before != after {
            core.agents.reread_by(&tab, &core.looms.rebaked(&loom, &role, before, after));
        }
    }
    Ok(Ok((edited.revision, edited.answer)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_record_that_cannot_be_read_is_told_apart_from_a_refusal() {
        let dir = tempfile::tempdir().unwrap();
        let (data, record) = (AppData(dir.path().to_path_buf()), Revision::default());
        let write = |text: &str| std::fs::write(dir.path().join("pins.json"), text).unwrap();
        let edit = |change: Result<(), &'static str>| edit(&data, &record, None, |_, _| change).map(|edited| edited.map(|edited| edited.after.0.len()));
        assert_eq!(edit(Err("no seat")), Ok(Err("no seat")));
        assert!(!dir.path().join("pins.json").exists(), "refused, nothing is written");
        assert_eq!(edit(Ok(())), Ok(Ok(1)), "the first is the bundled plugin's");
        write("[{}]");
        assert_eq!(edit(Err("no seat")), Err("FORMAT"), "and is not what the change would say");
        assert_eq!(std::fs::read_to_string(dir.path().join("pins.json")).unwrap(), "[{}]", "nor is it written over");
    }
}
