//! The commands an agent's own `xhana` runs (named in `loom_contract::XHANA`), wired to the
//! sessions that carry them out. Only a caller proven as a session's agent reaches them.

use crate::Core;
use loom_contract::{Access, Principal, Scope};
use loom_storage_io::Record;
use serde::Deserialize;
use serde_json::{Value, json};
use std::path::PathBuf;
use std::sync::Arc;

type Answer = Result<Value, Value>;

/// A refusal as the CLI reads it: `{code, peer?}`.
fn refused(refusal: impl serde::Serialize) -> Value {
    serde_json::to_value(refusal).unwrap_or_else(|_| json!({"code": "ARGS"}))
}

fn code(code: &'static str) -> Value {
    json!({ "code": code })
}

fn args<T: serde::de::DeserializeOwned>(value: Value) -> Result<T, Value> {
    serde_json::from_value(value).map_err(|_| code("ARGS"))
}

#[derive(Deserialize)]
struct Send {
    to: String,
    text: String,
    #[serde(default)]
    files: Vec<String>,
}

#[derive(Deserialize)]
struct Peek {
    of: String,
    lines: Option<usize>,
}

#[derive(Deserialize)]
struct Resume {
    address: String,
    minutes: Option<u64>,
}

#[derive(Deserialize)]
struct Open {
    role: String,
    agent: String,
    model: String,
    effort: Option<String>,
}

#[derive(Deserialize)]
struct Close {
    address: String,
}

pub(crate) fn is_command(name: &str) -> bool {
    loom_contract::XHANA.iter().any(|verb| verb.command == name)
}

pub(crate) fn run(core: &Arc<Core>, caller: &Principal<String>, name: &str, a: Value) -> Answer {
    let Principal::Agent { tab } = caller else { return Err(code("NO_SEAT")) };
    let agents = &core.agents;
    match name {
        "agent_peers" => agents.peers(tab).map(|roster| json!(roster)).map_err(refused),
        "agent_request" | "agent_respond" => {
            let a: Send = args(a)?;
            let letter = if name == "agent_request" { loom_agent_session::Letter::Request } else { loom_agent_session::Letter::Response };
            agents.send(tab, &a.to, letter, a.text, a.files).map(|queued| json!({ "to": a.to, "queued": queued })).map_err(refused)
        }
        "agent_peek" => {
            let a: Peek = args(a)?;
            agents.peek(tab, &a.of, a.lines).map(Value::String).map_err(refused)
        }
        "agent_resume_seat" => {
            let a: Resume = args(a)?;
            agents.resume_later(tab, &a.address, a.minutes).map(|wait| json!({ "to": a.address, "in": wait })).map_err(refused)
        }
        "agent_open" => open(core, tab, args(a)?),
        "agent_compact" => {
            let address = args::<Close>(a)?.address;
            agents.compact(tab, &address).map(|queued| json!({ "to": address, "queued": queued })).map_err(refused)
        }
        "agent_close_seat" => {
            let address = args::<Close>(a)?.address;
            let seat = agents.may_close(tab, &address).map_err(refused)?;
            change_layout(core, |layout| layout.remove_tab(&seat).then_some(()))?;
            agents.close(&seat);
            Ok(json!({ "closed": address }))
        }
        _ => Err(code("ARGS")),
    }
}

/// A new seat of `role` in the caller's group: a worker tab under the group's root, its session
/// started on the agent and model the caller named. Answers with its address.
fn open(core: &Arc<Core>, from: &str, a: Open) -> Answer {
    let agents = &core.agents;
    let (preset, group) = agents.may_open(from, &a.role).map_err(refused)?;
    if !agents.runtime().adapters().iter().any(|adapter| adapter.key == a.agent) || a.model.trim().is_empty() {
        return Err(code("ARGS"));
    }
    let tab = loom_remote::secret::<16>().map_err(|_| code("FULL"))?;
    let layout: loom_workspace::Layout = core.data().access(Record::Workspaces, loom_file::read_app_json).map_err(|_| code("FULL"))?;
    let directory = layout.workspaces.iter()
        .find(|w| w.tabs.iter().any(|t| t.id == group))
        .and_then(|w| w.folder.clone())
        .filter(|d| d.is_absolute() && d.is_dir())
        .or_else(std::env::home_dir)
        .unwrap_or_else(PathBuf::new);
    let choice = |value: String| loom_agent_session::OptionValue::Choice(value);
    let mut settings = vec![loom_agent_session::Setting { option: "model".into(), value: choice(a.model) }];
    settings.extend(a.effort.filter(|e| !e.trim().is_empty()).map(|e| loom_agent_session::Setting { option: "thought_level".into(), value: choice(e) }));
    let seating = loom_agent_session::Seating {
        brief: skill_bake::brief(&core.data().published_entry(&preset), &a.role),
        preset,
        role: a.role.clone(),
        group: group.clone(),
    };
    agents.start(&tab, &a.agent, &directory, settings, Some(seating)).map_err(code)?;
    if let Err(refusal) = change_layout(core, |layout| layout.add_worker(&group, &tab, &a.role)) {
        agents.close(&tab);
        return Err(refusal);
    }
    let address = agents.status(&tab).and_then(|s| s.address.clone());
    Ok(json!({ "address": address, "role": a.role }))
}

/// Changes the saved sidebar layout and tells every screen; `FULL` when `edit` cannot.
fn change_layout(core: &Core, edit: impl FnOnce(&mut loom_workspace::Layout) -> Option<()>) -> Result<(), Value> {
    let revision = core.workspaces.change(|| {
        core.data().access(Record::Workspaces, |path| {
            let mut layout: loom_workspace::Layout = loom_file::read_app_json::<loom_workspace::Layout>(path)?.normalized();
            edit(&mut layout).ok_or("FULL")?;
            loom_file::write_app_json(path, &layout.normalized())
        })
    }).map_err(code)?;
    core.publish("workspaces-changed", Access::Device(Scope::View), json!(revision));
    Ok(())
}
