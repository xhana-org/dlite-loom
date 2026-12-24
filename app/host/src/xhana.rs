//! The commands an agent's own `xhana` runs (named in `loom_contract::XHANA`), wired to the
//! sessions that carry them out. Only a caller proven as a session's agent reaches them.

use crate::Core;
use loom_contract::Principal;
use serde::Deserialize;
use serde_json::{Value, json};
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
#[serde(deny_unknown_fields)]
struct Send {
    to: String,
    text: String,
    #[serde(default)]
    files: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Peek {
    of: String,
    lines: Option<usize>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Resume {
    address: String,
    minutes: Option<u64>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Relay {
    address: String,
    target: String,
    turns: Option<u64>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Open {
    role: String,
    model: String,
    branch: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Ask {
    steps: Vec<loom_agent_session::AskStep>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Read {
    #[serde(default)]
    ids: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Seat {
    address: String,
}

/// A plugin to place, or with no place to turn off, and for whom.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Placing {
    plugin: String,
    place: Option<String>,
    scope: Option<String>,
    role: Option<String>,
}

fn refusal(code: &'static str, detail: &str) -> Value {
    json!({ "code": code, "detail": detail })
}

/// The role an agent names (`all`: any), one of its own preset.
fn role_named(core: &Core, tab: &str, word: &str) -> Result<Option<String>, Value> {
    if word == "all" {
        return Ok(None);
    }
    let roles = core.presets.roles(&core.agents.preset_of(tab).map_err(refused)?);
    roles.into_iter().find(|role| role == word).map(Some).ok_or_else(|| refusal("NO_ROLE", word))
}

/// What `word`, when one is said, names; `code` refuses one that names nothing.
fn named<T: serde::de::DeserializeOwned>(word: Option<&str>, code: &'static str) -> Result<Option<T>, Value> {
    word.map(|word| serde_json::from_value(json!(word)).map_err(|_| refusal(code, word))).transpose()
}

/// Places a plugin for the sessions the caller says, or turns it off for them, as the session it works for has it.
fn place(core: &Core, tab: &str, a: &Placing) -> Answer {
    use loom_workspace::{Refused, Scope, Wish};
    let name = a.plugin.strip_prefix("plugins.").unwrap_or(&a.plugin);
    let waits = crate::commands::plugin_waits(core, name).map_err(|()| refusal("NOT_INSTALLED", name))?;
    let wish = Wish {
        name,
        side: named(a.place.as_deref(), "NO_PLACE")?,
        reach: named(a.scope.as_deref(), "NO_SCOPE")?,
        role: a.role.as_deref().map(|word| role_named(core, tab, word)).transpose()?,
        used: core.presets.plugins().iter().any(|p| p.name == name),
    };
    let changed = crate::pins::change(core, None, |layout, pins| {
        let home = |session: &str| layout.here(session).map(|here| here.workspace.to_owned());
        let here = layout.root_of(tab).ok_or_else(|| code("NO_SEAT"))?;
        pins.grant(wish, here, &home).map_err(|why| match why {
            Refused::NotPlaced => refusal("NOT_PLACED", name),
            Refused::Role => refusal("WHICH_ROLE", name),
            Refused::Taken(there) => refusal("PLACE_TAKEN", ["name", "path", "url", "kind"].iter().find_map(|key| there[key].as_str()).unwrap_or_default()),
        })
    });
    let (_, pin) = changed.map_err(|failed| refusal("NO_RECORD", failed))??;
    let state = a.place.as_ref().map_or("off".to_owned(), |place| format!("placed at {place}"));
    let sessions = match pin.audience.scope {
        Scope::Session(_) => "this session",
        Scope::Workspace(_) => "this workspace",
        Scope::All => "all workspaces",
    };
    let lines = [
        Some(format!("{name}: {state} in {sessions}, for {}", pin.audience.role.as_deref().unwrap_or("every role"))),
        (pin.on && waits == Ok(true)).then(|| "Next: the app asks the user to approve it; until then it shows no new values, and agents do not read it.".into()),
        waits.err().filter(|_| pin.on).map(|why| format!("Its scripts are refused: {why}.")),
    ];
    Ok(Value::String(lines.into_iter().flatten().collect::<Vec<_>>().join("\n")))
}

pub(crate) fn is_command(name: &str) -> bool {
    loom_contract::XHANA.iter().any(|verb| verb.command == name)
}

/// One command, one call to the sessions: its arguments read as the table names them, its answer
/// or refusal given back as it is.
pub(crate) fn run(core: &Arc<Core>, caller: &Principal<String>, name: &str, a: Value) -> Answer {
    let Principal::Agent { tab } = caller else { return Err(code("NO_SEAT")) };
    let agents = &core.agents;
    match name {
        "agent_read" => agents.read_doc(tab, &args::<Read>(a)?.ids).map_err(refused),
        "agent_peers" => agents.peers(tab).map(|roster| roster.text()).map(Value::String).map_err(refused),
        "agent_request" => {
            let a: Send = args(a)?;
            agents.request(tab, &a.to, a.text, a.files).map(Value::String).map_err(refused)
        }
        "agent_respond" => {
            let a: Send = args(a)?;
            agents.respond(tab, &a.to, a.text, a.files).map(Value::String).map_err(refused)
        }
        "agent_peek" => {
            let a: Peek = args(a)?;
            agents.peek(tab, &a.of, a.lines).map(Value::String).map_err(refused)
        }
        "agent_resume_seat" => {
            let a: Resume = args(a)?;
            agents.resume_later(tab, &a.address, a.minutes).map(Value::String).map_err(refused)
        }
        "agent_relay_seat" => {
            let a: Relay = args(a)?;
            agents.relay(tab, &a.address, &a.target, a.turns).map(Value::String).map_err(refused)
        }
        "agent_create_seat" => {
            let a: Open = args(a)?;
            let seat = loom_agent_session::OpenSeat { role: a.role, model: a.model, branch: a.branch };
            agents.open_seat(tab, seat).map(Value::String).map_err(refused)
        }
        "agent_compact" => {
            agents.compact(tab, &args::<Seat>(a)?.address).map(Value::String).map_err(refused)
        }
        "agent_close_seat" => {
            agents.close_seat(tab, &args::<Seat>(a)?.address).map(Value::String).map_err(refused)
        }
        "agent_delete_seat" => {
            core.runtime.block_on(agents.delete_seat(tab, &args::<Seat>(a)?.address)).map(Value::String).map_err(refused)
        }
        "agent_quota" => Ok(Value::String(core.quota.for_agents(core.agents.metered()))),
        "agent_ask_user" => {
            let a: Ask = args(a)?;
            agents.ask_user(tab, a.steps).map(Value::String).map_err(refused)
        }
        "agent_place_plugin" | "agent_unplace_plugin" => place(core, tab, &args(a)?),
        _ => Err(code("ARGS")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use loom_contract::{ArgForm, XHANA};

    /// Arguments as the CLI would send them for `verb`, every one given; those after a group in
    /// its one entry.
    fn sample(verb: &loom_contract::XhanaVerb) -> Value {
        let value = |form| match form {
            ArgForm::Count(_) => json!(3),
            ArgForm::Many(_) | ArgForm::List(_) | ArgForm::Words => json!(["a.txt"]),
            ArgForm::Word | ArgForm::Flag(_) | ArgForm::Message | ArgForm::Group(..) => json!("x"),
        };
        let group = verb.args.iter().position(|a| matches!(a.form, ArgForm::Group(..))).unwrap_or(verb.args.len());
        let mut args: serde_json::Map<_, _> = verb.args[..group].iter().map(|a| (a.key.to_owned(), value(a.form))).collect();
        if let Some(g) = verb.args.get(group) {
            let ArgForm::Group(_, inner) = g.form else { unreachable!() };
            let mut entry: serde_json::Map<_, _> = verb.args[group + 1..].iter().filter(|a| !matches!(a.form, ArgForm::Group(..))).map(|a| (a.key.to_owned(), value(a.form))).collect();
            entry.insert(inner.to_owned(), json!("x"));
            let others = verb.args[group + 1..].iter().filter_map(|a| if let ArgForm::Group(_, inner) = a.form { Some(json!({ inner: "x" })) } else { None });
            args.insert(g.key.to_owned(), std::iter::once(entry.into()).chain(others).collect::<Vec<Value>>().into());
        }
        args.into()
    }

    #[test]
    fn every_command_in_the_table_reads_into_its_arguments() {
        for verb in XHANA {
            let a = sample(verb);
            let read = match verb.command {
                "agent_peers" | "agent_quota" => true,
                "agent_read" => args::<Read>(a).is_ok(),
                "agent_request" | "agent_respond" => args::<Send>(a).is_ok(),
                "agent_peek" => args::<Peek>(a).is_ok(),
                "agent_resume_seat" => args::<Resume>(a).is_ok(),
                "agent_relay_seat" => args::<Relay>(a).is_ok(),
                "agent_create_seat" => args::<Open>(a).is_ok(),
                "agent_compact" | "agent_close_seat" | "agent_delete_seat" => args::<Seat>(a).is_ok(),
                "agent_ask_user" => args::<Ask>(a).is_ok(),
                "agent_place_plugin" | "agent_unplace_plugin" => args::<Placing>(a).is_ok(),
                other => panic!("{other} has no arguments to read into"),
            };
            assert!(read, "{} does not read the keys its table names", verb.command);
        }
    }
}
