//! The extension builder: a role that builds plugins and presets for the user, and the two guides it reads.
//! Its documents are the app's own (`builtin/`), given as they are written: nothing a user's preset holds,
//! their own or one they were given, reaches them, and none of them names a role of it. A user's role may be
//! joined to it: the two then talk, and the user's role reads who that is.
use crate::model::{Edge, Preset, Role};
use serde::{Deserialize, Serialize};
use serde_json::json;

const ROLE: &str = include_str!("../builtin/extension-builder-role.md");
/// The guides it reads when it needs them: each id, when that is, and the text.
const GUIDES: [(&str, &str, &str); 2] = [
    ("system_plugin-authoring", "플러그인 빌드법. 플러그인을 만들거나 고치기 전에 읽는다.", include_str!("../builtin/plugin-authoring.md")),
    ("system_skill-authoring", "스킬 빌드법. 스킬 프리셋(`.toml`)을 만들거나 고치기 전에 읽는다.", include_str!("../builtin/skill-authoring.md")),
];
/// The commands written out in its document. Their words are the shipped preset's ([`Preset::fill_commands`]).
const COMMANDS: [&str; 3] = ["talk", "askuser", "plugin"];
/// What roles joined to it read of it: enough to know what to hand over.
const DESCRIPTION: &str = "플러그인(화면, 데이터, 스크립트, MCP·외부 서비스 연동)과 스킬 프리셋(`.toml`)을 만들고 고치고 배치하는 에이전트. 이런 제작은 직접 하지 않고 여기에 맡긴다.";
/// The shipped preset's role that talks to the user, joined to it until the user says otherwise. In a preset
/// with no such role, the user joins one.
const FIRST_JOINED: &str = "roles.orchestrator";

/// The extension builder, as its own preset.
pub fn extension_builder() -> Preset {
    let text = |text: &str| json!({ "body": { "text": text } });
    let guides: serde_json::Map<_, _> = GUIDES.iter()
        .map(|(id, when, guide)| ((*id).to_owned(), json!({ "description": { "text": when }, "blocks": [text(guide)] }))).collect();
    let stack: Vec<String> = std::iter::once("commands".to_owned()).chain(GUIDES.iter().map(|(id, ..)| format!("skills.{id}"))).collect();
    serde_json::from_value(json!({
        "entry": {},
        "roles": { "system_builder": {
            "position": [-260, 8], "description": { "text": DESCRIPTION }, "stack": stack, "commands": COMMANDS, "inlineCommands": COMMANDS,
            "blocks": [text(ROLE), { "slot": "commands", "title": { "text": "사용 가능한 xhana CLI 명령" } }, { "slot": "references" }],
        } },
        "skills": guides,
        "edges": [{ "from": "entry", "to": "roles.system_builder" }, { "from": FIRST_JOINED, "to": "roles.system_builder" }],
    })).expect("extension_builder")
}

/// Whether `path` names one of its nodes. No id of a user's preset holds a `_`, so none can pass for one.
pub(crate) fn is_system(path: &str) -> bool {
    path.split_once('.').is_some_and(|(_, id)| id.starts_with("system_"))
}

/// The edges between roles of a preset and system roles: the ones the system preset comes with, until the
/// user's save. The app keeps them beside the preset, whose file never names a system node.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(transparent)]
pub struct Joined(Vec<Edge>);

impl Preset {
    /// The preset as its file holds it, and its roles' edges to system roles, which the editor draws as any.
    pub fn split(mut self) -> (Preset, Joined) {
        let system_role = |end: &str| is_system(end) && end.starts_with("roles.");
        let user_role = |end: &str| end.strip_prefix("roles.").is_some_and(|id| self.roles.contains_key(id));
        let (joined, own) = std::mem::take(&mut self.edges).into_iter()
            .partition(|e| system_role(&e.from) && user_role(&e.to) || user_role(&e.from) && system_role(&e.to));
        self.edges = own;
        (self, Joined(joined))
    }

    /// The preset as the editor draws it, with those of `joined` whose own role it has.
    pub(crate) fn join(mut self, joined: Joined) -> Preset {
        let ends = joined.0.into_iter().filter(|e| self.node(if is_system(&e.from) { &e.to } else { &e.from }).is_some());
        let ends: Vec<Edge> = ends.collect();
        self.edges.extend(ends);
        self
    }

    /// Takes from the system preset the edges to roles that are not its own: how a user's preset is joined at first.
    pub(crate) fn take_joined(&mut self) -> Joined {
        let (own, joined) = std::mem::take(&mut self.edges).into_iter()
            .partition(|e| self.node(&e.from).is_some() && self.node(&e.to).is_some());
        self.edges = own;
        Joined(joined)
    }

    /// Gives the system preset the command documents its roles name, as the shipped preset has them: a command is
    /// told in one place, and no user's edit of theirs reaches a system role.
    pub(crate) fn fill_commands(&mut self, shipped: impl FnOnce() -> Preset) {
        let named: Vec<String> = self.roles.values().flat_map(|role| role.commands.iter().flatten().cloned()).collect();
        if named.is_empty() {
            return;
        }
        let shipped = shipped();
        for id in named {
            let doc = shipped.commands.get(&id).unwrap_or_else(|| panic!("the shipped preset has no command {id}"));
            self.commands.insert(id, doc.clone());
        }
    }

    /// The system preset as the editor draws it: its roles alone. What they read is the app's to keep.
    pub(crate) fn roles_alone(&self) -> Preset {
        let mut drawn = self.clone();
        drawn.skills.clear();
        drawn.commands.clear();
        drawn.docs.clear();
        for role in drawn.roles.values_mut() {
            role.stack.clear();
            role.commands = None;
            role.inline_commands.clear();
        }
        drawn
    }

    /// Joins the copy that bakes: each system role an edge names gets a place in it, with what it is and
    /// nothing it reads. An edge with an end that is gone, in the preset or in this app, is left out.
    pub(crate) fn fill_system(&mut self, system: &Preset, joined: Joined) {
        for edge in joined.0 {
            let (own, theirs) = if is_system(&edge.from) { (&edge.to, &edge.from) } else { (&edge.from, &edge.to) };
            let role = theirs.strip_prefix("roles.").and_then(|id| Some((id, system.roles.get(id)?)));
            let (Some((id, role)), Some(_)) = (role, self.node(own)) else { continue };
            self.roles.entry(id.to_owned()).or_insert_with(|| Role { description: role.description.clone(), ..Role::default() });
            self.edges.push(edge);
        }
    }
}
