//! The commands an agent's own `xhana` runs (named in `loom_contract::XHANA`), wired to the
//! sessions that carry them out. Only a caller proven as a session's agent reaches them.

use crate::Core;
use loom_agent_session::Party;
use loom_contract::{PLUGINS, Principal, Span};
use std::time::Duration;
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

type Answer = Result<Value, Value>;

/// How long one `receive` waits before its caller asks again.
const RECEIVE: Duration = Duration::from_secs(20);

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
    /// Left out by a plugin's script alone.
    #[serde(default)]
    to: String,
    #[serde(default)]
    wait: Option<u64>,
    text: String,
    #[serde(default)]
    files: Vec<String>,
}

impl Send {
    /// One that says something, in words or files.
    fn read(a: Value) -> Result<Self, Value> {
        args::<Self>(a).and_then(|a| if a.text.trim().is_empty() && a.files.is_empty() { Err(code("ARGS")) } else { Ok(a) })
    }
}

/// `xhana code`: what to find (`def`, `ref`, `impl`; `outline`: a file's definitions, `target` being the file), a
/// name or `path:line[:column]`, the file a name is asked
/// from, how many, whether references unlinked to the definitions are shown too, and the folder the agent works in.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Code {
    query: String,
    target: String,
    context: Option<String>,
    limit: Option<usize>,
    #[serde(default)]
    all: bool,
    root: std::path::PathBuf,
}

/// Places `xhana code` shows when not told: few, for an agent's reading; the rest are counted on a last line.
const CODE_PLACES: usize = 20;
/// Parts `xhana code outline` shows when not told: a whole file's map, most files'.
const OUTLINE_PARTS: usize = 100;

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

/// `xhana notify`: words for the user's devices, now or `minutes` from now.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Notify {
    text: String,
    minutes: Option<u64>,
}

/// How far ahead an agent's notification can be: a week.
const NOTIFY_MINUTES: u64 = 7 * 24 * 60;

/// A plugin to place, or with no place to turn off, and for whom.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Placing {
    plugin: String,
    place: Option<String>,
    scope: Option<String>,
    role: Option<String>,
    #[serde(default)]
    agent: Vec<String>,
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

/// A specific role in the caller's preset (never `all`).
fn specific_role(core: &Core, tab: &str, word: &str) -> Result<String, Value> {
    let roles = core.presets.roles(&core.agents.preset_of(tab).map_err(refused)?);
    roles.into_iter().find(|role| role == word).ok_or_else(|| refusal("NO_ROLE", word))
}

/// What `word`, when one is said, names; `code` refuses one that names nothing.
fn named<T: serde::de::DeserializeOwned>(word: Option<&str>, code: &'static str) -> Result<Option<T>, Value> {
    word.map(|word| serde_json::from_value(json!(word)).map_err(|_| refusal(code, word))).transpose()
}

/// Places a plugin on screen (or background) and optionally grants/revokes a specific role's agent access in the preset.
fn place(core: &Core, tab: &str, a: &Placing) -> Answer {
    use loom_workspace::{Refused, Scope, Wish};
    let name = a.plugin.strip_prefix(PLUGINS).unwrap_or(&a.plugin);
    let shelf = crate::plugins::shelf(&core.data());
    if !shelf.names().iter().any(|there| there == name) {
        return Err(refusal("NOT_INSTALLED", name));
    }
    let state = core.scripts.state(name);
    let agent_roles: Vec<String> = a.agent.iter().map(|word| specific_role(core, tab, word)).collect::<Result<_, _>>()?;
    let wish = Wish {
        name,
        side: named(a.place.as_deref(), "NO_PLACE")?,
        has_view: shelf.has_view(name),
        reach: named::<Span>(a.scope.as_deref(), "NO_SCOPE")?,
        role: a.role.as_deref().map(|word| role_named(core, tab, word)).transpose()?,
        at: crate::now_ms(),
    };
    let changed = crate::pins::change(core, None, |layout, pins| {
        let home = |session: &str| layout.here(session).map(|here| here.workspace.to_owned());
        let here = layout.root_of(tab).ok_or_else(|| code("NO_SEAT"))?;
        pins.grant(wish, here, &home).map_err(|why| match why {
            Refused::NotPlaced => refusal("NOT_PLACED", name),
            Refused::Taken(there) => refusal("PLACE_TAKEN", ["name", "path", "url", "kind"].iter().find_map(|key| there[key].as_str()).unwrap_or_default()),
        })
    });
    let (_, pin) = changed.map_err(|failed| refusal("NO_RECORD", failed))??;
    // Update the preset's `.plugins.toml` only for roles explicitly passed via `--agent`.
    if !agent_roles.is_empty() {
        let preset = core.agents.preset_of(tab).map_err(refused)?;
        let mut last_revision = None;
        for role in &agent_roles {
            let edited = if pin.on {
                core.presets.list_plugin(&preset, role, name)
            } else {
                core.presets.unlist_plugin(&preset, role, name)
            }.map_err(|failed| refusal("NO_RECORD", failed))?;
            if edited.is_some() {
                last_revision = edited;
            }
        }
        if let Some(revision) = last_revision {
            core.publish("presets-changed", loom_contract::Access::Device(loom_contract::Scope::View), json!(revision));
        }
    }
    let where_to = if pin.on { format!("placed at {}", json!(pin.side).as_str().unwrap_or_default()) } else { "off".to_owned() };
    let sessions = match pin.audience.scope {
        Scope::Session(_) => "this session",
        Scope::Workspace(_) => "this workspace",
        Scope::All => "all workspaces",
    };
    let agent_note = if agent_roles.is_empty() {
        String::new()
    } else if pin.on {
        format!(", agent access: {}", agent_roles.join(", "))
    } else {
        format!(", agent access removed: {}", agent_roles.join(", "))
    };
    let lines = [
        Some(format!("{name}: {where_to} in {sessions}, screen: {}{agent_note}", pin.audience.role.as_deref().unwrap_or("all"))),
        state.problem.filter(|_| pin.on).map(|why| format!("Its plugin.toml cannot be used: {why}.")),
    ];
    Ok(Value::String(lines.into_iter().flatten().collect::<Vec<_>>().join("\n")))
}

pub(crate) fn is_command(name: &str) -> bool {
    loom_contract::XHANA.iter().any(|verb| verb.command == name)
}

/// One command, one call to the sessions: its arguments read as the table names them, its answer
/// or refusal given back as it is.
pub(crate) fn run(core: &Arc<Core>, caller: &Principal<String>, name: &str, a: Value) -> Answer {
    use loom_agent_session::GroupCommand;
    let agents = &core.agents;
    let (tab, binding) = match caller {
        Principal::Agent { tab, binding } => (tab, *binding),
        Principal::Plugin { name: plugin } => {
            let from = Party::Plugin(plugin.clone());
            return match name {
                "agent_receive" => Ok(json!(core.scripts.receive(plugin, RECEIVE))),
                "agent_request" | "agent_respond" => {
                    let a = Send::read(a)?;
                    if name == "agent_request" {
                        agents.request(&from, &a.to, a.text, a.files, a.wait)
                    } else {
                        agents.respond(&from, &a.to, Ok(a.text), a.files)
                    }.map(Value::String).map_err(refused)
                }
                _ => Err(code("DENIED")),
            };
        }
        _ => return Err(code("NO_SEAT")),
    };
    let group = |command| agents.group_command(tab, binding, command).map_err(refused);
    match name {
        "agent_read" => return group(GroupCommand::Read(args::<Read>(a)?.ids)),
        "agent_peers" => return group(GroupCommand::Peers),
        "agent_request" => {
            let Send { to, text, files, wait } = Send::read(a)?;
            return group(GroupCommand::Request { to, text, files, wait });
        }
        "agent_respond" => {
            let Send { to, text, files, .. } = Send::read(a)?;
            return group(GroupCommand::Respond { to, text, files });
        }
        "agent_ask_user" => return agents.ask_user(tab, binding, args::<Ask>(a)?.steps).map(Value::String).map_err(refused),
        _ => agents.check_binding(tab, binding).map_err(code)?,
    }
    match name {
        "agent_receive" => Err(code("DENIED")),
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
        "agent_notify" => {
            let Notify { text, minutes } = args(a)?;
            let minutes = minutes.unwrap_or(0);
            if minutes > NOTIFY_MINUTES {
                return Err(code("NOTICE_TIME"));
            }
            let at_s = (crate::now_ms() / 1000) as i64 + (minutes * 60) as i64;
            let raise = loom_notice::Raise { kind: loom_contract::NoticeKind::Agent, grade: loom_contract::NoticeGrade::Agent, at_s, text: Some(text) };
            core.notify(raise).map_err(code)?;
            Ok(Value::String(match minutes {
                0 => "Notification sent to the user's devices.".to_owned(),
                n => format!("Notification goes to the user's devices in {n} min."),
            }))
        }
        "agent_place_plugin" | "agent_unplace_plugin" => place(core, tab, &args(a)?),
        "agent_code" => {
            let Code { query, target, context, limit, all, root: here } = args(a)?;
            // One index for the whole repository, wherever in it the agent is; what it writes is read from where it is.
            let root = loom_code_nav::tree_root(&here);
            let from_here = |file: &str| here.join(file).to_string_lossy().into_owned();
            let nav = &core.code_nav;
            // What cannot be found is an answer too, said in the words an agent reads.
            let missed = |why: &str| match why {
                // Not the same as `none`: nothing can be read from such a file at all.
                "UNSUPPORTED" => format!("{query} {target}: unsupported (no language adapter reads this file)"),
                "NO_FILE" => format!("{query} {target}: no such file"),
                _ => format!("{query} {target}: the folder cannot be read"),
            };
            if query == "outline" {
                let limit = limit.unwrap_or(OUTLINE_PARTS).clamp(1, 500);
                return Ok(Value::String(nav.outline(&root, &from_here(&target), limit).map_or_else(missed, |o| o.for_agents())));
            }
            let ask = match loom_code_nav::Ask::read(&here, &target, None) {
                loom_code_nav::Ask::At { file, line, column } => loom_code_nav::Ask::At { file: from_here(&file), line, column },
                loom_code_nav::Ask::Name { name, .. } => loom_code_nav::Ask::Name { name, from: context.as_deref().map(from_here) },
            };
            let limit = limit.unwrap_or(CODE_PLACES).clamp(1, 100);
            let place = match &ask { loom_code_nav::Ask::At { file, line, .. } => Some((file.clone(), *line)), _ => None };
            let found = match query.as_str() {
                "def" => nav.definition(&root, ask, limit),
                "ref" => nav.references(&root, ask, limit, all),
                "impl" => nav.implementations(&root, ask, limit),
                _ => return Err(code("ARGS")),
            };
            Ok(Value::String(match found {
                Ok(found) => found.for_agents(&query),
                Err("NO_SYMBOL") => {
                    let hint = place.and_then(|(file, line)| nav.hint(&root, &file, line));
                    format!("{query} {target}: no name there{}", hint.map(|h| format!("\n{h}")).unwrap_or_default())
                }
                Err(why) => missed(why),
            }))
        }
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
            ArgForm::Switch(_) => json!(true),
            ArgForm::Many(_) | ArgForm::List(_) | ArgForm::Words => json!(["a.txt"]),
            ArgForm::Word | ArgForm::Flag(_) | ArgForm::Message | ArgForm::Group(..) | ArgForm::Cwd => json!("x"),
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
    fn a_letter_says_something_in_words_or_files() {
        let read = |text: &str, files: &[&str]| Send::read(json!({ "to": "kiwi", "text": text, "files": files })).map(|_| ());
        assert_eq!((read("hi", &[]), read("", &["a.md"]), read(" \n", &[])), (Ok(()), Ok(()), Err(code("ARGS"))));
    }

    #[test]
    fn every_command_in_the_table_reads_into_its_arguments() {
        for verb in XHANA {
            let a = sample(verb);
            let read = match verb.command {
                "agent_peers" | "agent_quota" | "agent_receive" => true,
                "agent_notify" => args::<Notify>(a).is_ok(),
                "agent_read" => args::<Read>(a).is_ok(),
                "agent_request" | "agent_respond" => Send::read(a).is_ok(),
                "agent_peek" => args::<Peek>(a).is_ok(),
                "agent_resume_seat" => args::<Resume>(a).is_ok(),
                "agent_relay_seat" => args::<Relay>(a).is_ok(),
                "agent_create_seat" => args::<Open>(a).is_ok(),
                "agent_compact" | "agent_close_seat" | "agent_delete_seat" => args::<Seat>(a).is_ok(),
                "agent_ask_user" => args::<Ask>(a).is_ok(),
                "agent_place_plugin" | "agent_unplace_plugin" => args::<Placing>(a).is_ok(),
                "agent_code" => args::<Code>(a).is_ok(),
                other => panic!("{other} has no arguments to read into"),
            };
            assert!(read, "{} does not read the keys its table names", verb.command);
        }
    }
}
