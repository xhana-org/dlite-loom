//! The views pinned around the chat: where each stands and which sessions it is for. What a session shows is
//! what its agent reads, and this record alone says so (`Pins::shown`). The screens draw by the same rules
//! (`ui/shared/state/pinRules.ts`), held to them by `tests/pin-cases.json`. Panel sizes are each device's own.
use crate::Layout;
use loom_contract::Span;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashSet;

/// Where a pinned view stands. The names are the agents' too (`xhana place-plugin`).
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Side {
    /// Above the chat.
    Header,
    /// The app's bottom bar, which lines up any number, each one line high.
    Footer,
    /// The line above the input box.
    Composer,
    /// The column right of the chat, which stacks any number.
    SidebarRight,
    /// Nowhere on the screen, any number: its audience has it all the same.
    Background,
}

impl Side {
    /// Whether it holds any number of views, none hiding another.
    fn holds_many(self) -> bool {
        matches!(self, Side::Footer | Side::SidebarRight | Side::Background)
    }
}

/// The sessions a pinned view is for.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Scope {
    Session(String),
    Workspace(String),
    All,
}

/// Whom a pinned view is for: the sessions of a scope, all of them or those of one role, by its path.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Audience {
    pub scope: Scope,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
}

/// A session, the workspace it is in and its role; no session: the workspace's sessions of that role.
#[derive(Clone, Copy, Default, Deserialize)]
pub struct Here<'a> {
    #[serde(default)]
    pub session: Option<&'a str>,
    pub workspace: &'a str,
    #[serde(default)]
    pub role: Option<&'a str>,
}

impl Scope {
    fn holds(&self, here: Here) -> bool {
        match self {
            Scope::Session(id) => here.session == Some(id),
            Scope::Workspace(id) => id == here.workspace,
            Scope::All => true,
        }
    }
}

impl Audience {
    fn holds(&self, here: Here) -> bool {
        self.scope.holds(here) && (self.role.is_none() || self.role.as_deref() == here.role)
    }

    /// For how many: what is for fewer goes before what is for more.
    fn width(&self) -> (u8, bool) {
        (match self.scope { Scope::Session(_) => 0, Scope::Workspace(_) => 1, Scope::All => 2 }, self.role.is_none())
    }

    /// Whether all of `other`'s sessions are among these. `home`: the workspace a session is in.
    fn covers(&self, other: &Audience, home: &dyn Fn(&str) -> Option<String>) -> bool {
        let scope = match (&self.scope, &other.scope) {
            (Scope::All, _) => true,
            (Scope::Workspace(id), Scope::Session(session)) => home(session).as_ref() == Some(id),
            (own, other) => own == other,
        };
        scope && (self.role.is_none() || self.role == other.role)
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Pin {
    pub side: Side,
    #[serde(flatten)]
    pub audience: Audience,
    /// Off, it is shown and read by none of its audience, and keeps its place.
    pub on: bool,
    /// Its share of the column's height, against its neighbours'.
    #[serde(default = "one")]
    pub weight: f64,
    /// In the footer: lined up to its right end, where the user dragged it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub end: bool,
    /// When it was last put for one session (Unix ms): of a plugin's, the latest owns it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub since: Option<u64>,
    /// What it shows, as the screens write it.
    pub view: Value,
}

fn one() -> f64 {
    1.0
}

impl Pin {
    pub fn plugin(name: &str, side: Side, audience: Audience, on: bool) -> Self {
        Self { side, audience, on, weight: one(), end: false, since: None, view: json!({ "kind": "plugin", "name": name }) }
    }

    /// The plugin it shows, when it shows one.
    pub fn name(&self) -> Option<&str> {
        self.view["name"].as_str().filter(|_| self.view["kind"] == "plugin")
    }
}

/// What an agent asks of a plugin. What it leaves out stays as it was where the agent works.
pub struct Wish<'a> {
    pub name: &'a str,
    /// Where to; none: off.
    pub side: Option<Side>,
    /// It has something to show. One with nothing stands in the background, wherever it is put.
    pub has_view: bool,
    pub reach: Option<Span>,
    /// For which role; `Some(None)`: any.
    pub role: Option<Option<String>>,
    /// Agents use it, so it says for which role.
    pub used: bool,
    /// Now, in Unix ms.
    pub at: u64,
}

/// Why a wish was not granted.
#[derive(Debug, PartialEq)]
pub enum Refused {
    /// To turn off what is on nowhere here.
    NotPlaced,
    /// It does not say for which role.
    Role,
    /// This view is there, and one of the two would hide the other.
    Taken(Value),
}

/// Every pinned view, those of a column in their order.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(transparent)]
pub struct Pins(pub Vec<Pin>);

impl Pins {
    /// What `here` shows: of each view the pin for the fewest, when that is on, and of those at a side which
    /// holds one, again the pin for the fewest.
    pub fn shown(&self, here: Here) -> Vec<&Pin> {
        let held: Vec<&Pin> = self.0.iter().filter(|p| p.audience.holds(here)).collect();
        let first = |pin: &Pin, of: &dyn Fn(&Pin) -> bool| held.iter().copied().filter(|p| of(p)).min_by_key(|p| p.audience.width()).is_some_and(|p| std::ptr::eq(p, pin));
        let stands = |pin: &Pin| pin.on && first(pin, &|p| p.view == pin.view);
        held.iter().copied().filter(|pin| stands(pin) && (pin.side.holds_many() || first(pin, &|p| p.side == pin.side && stands(p)))).collect()
    }

    /// The plugins `here` shows: its agent reads those its role lists, and those put there for its session alone.
    pub fn plugins(&self, here: Here) -> Vec<String> {
        self.shown(here).into_iter().filter_map(Pin::name).map(str::to_owned).collect()
    }

    /// Those of them put there for the session alone.
    pub fn given(&self, here: Here) -> Vec<String> {
        self.shown(here).into_iter().filter(|pin| matches!(pin.audience.scope, Scope::Session(_))).filter_map(Pin::name).map(str::to_owned).collect()
    }

    /// The plugins some pin has on, for anyone.
    pub fn on(&self) -> HashSet<String> {
        self.0.iter().filter(|p| p.on).filter_map(Pin::name).map(str::to_owned).collect()
    }

    /// Those of them an open session has. A session is open while its tab is in `layout`; `role_of` tells the role
    /// of one that has begun.
    pub fn open(&self, layout: &Layout, role_of: impl Fn(&str) -> Option<Option<String>>) -> HashSet<String> {
        layout.agent_tabs().filter_map(|tab| {
            let role = role_of(tab)?;
            Some(self.plugins(Here { role: role.as_deref(), ..layout.here(tab)? }))
        }).flatten().collect()
    }

    /// The session that owns plugin `name`, which its scripts write to: of the open ones it is on for by itself, the
    /// latest.
    pub fn owner(&self, layout: &Layout, name: &str) -> Option<&str> {
        let own = self.0.iter().filter(|p| p.on && p.name() == Some(name)).filter_map(|p| match &p.audience.scope {
            Scope::Session(id) => layout.here(id).map(|_| (p.since, id.as_str())),
            _ => None,
        });
        own.max_by_key(|(since, _)| *since).map(|(_, id)| id)
    }

    /// Places a plugin, or turns it off, as an agent asks.
    pub fn grant(&mut self, wish: Wish, here: Here, home: &dyn Fn(&str) -> Option<String>) -> Result<Pin, Refused> {
        let said = |p: &&Pin| wish.role.as_ref().is_none_or(|role| p.audience.role.is_none() || p.audience.role == *role);
        let ours = self.0.iter().filter(|p| p.name() == Some(wish.name) && p.audience.scope.holds(here)).filter(said);
        let last = ours.min_by_key(|p| (!p.on, p.audience.width())).filter(|p| p.on || wish.side.is_some());
        let side = wish.side.or(last.map(|p| p.side)).map(|side| if wish.has_view { side } else { Side::Background }).ok_or(Refused::NotPlaced)?;
        let scope = match (wish.reach, last) {
            (Some(Span::All), _) => Scope::All,
            (Some(Span::Session), _) => Scope::Session(here.session.unwrap_or_default().to_owned()),
            (None, Some(last)) => last.audience.scope.clone(),
            _ => Scope::Workspace(here.workspace.to_owned()),
        };
        let role = match (wish.role, last) {
            // A session has one role.
            _ if matches!(scope, Scope::Session(_)) => None,
            (Some(role), _) => role,
            (None, Some(last)) => last.audience.role.clone(),
            (None, None) if wish.used => return Err(Refused::Role),
            (None, None) => None,
        };
        let since = matches!(scope, Scope::Session(_)).then_some(wish.at);
        let pin = Pin { since, end: last.is_some_and(|p| p.end), ..Pin::plugin(wish.name, side, Audience { scope, role }, wish.side.is_some()) };
        self.put(pin.clone(), here, home).map(|()| pin).map_err(Refused::Taken)
    }

    /// Puts `pin` for its audience. The last word holds: what was said of its view for any of them goes. One
    /// on is refused where `here` shows another view that would hide it or be hidden: `Err` is that view.
    fn put(&mut self, pin: Pin, here: Here, home: &dyn Fn(&str) -> Option<String>) -> Result<(), Value> {
        let here = Here { role: pin.audience.role.as_deref(), ..here };
        let rival = |p: &&Pin| p.side == pin.side && p.view != pin.view && p.audience.width() <= pin.audience.width();
        if let Some(there) = self.shown(here).into_iter().find(rival).filter(|_| pin.on && !pin.side.holds_many()) {
            return Err(there.view.clone());
        }
        let goes = |p: &Pin| p.view == pin.view && pin.audience.covers(&p.audience, home);
        let at = self.0.iter().position(goes).unwrap_or(self.0.len());
        self.0.retain(|p| !goes(p));
        self.0.insert(at, pin);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[derive(Deserialize)]
    struct Cases {
        homes: HashMap<String, String>,
        shown: Vec<Shown>,
        put: Vec<Put>,
    }

    #[derive(Deserialize)]
    struct Shown {
        why: String,
        pins: Vec<String>,
        here: Value,
        expect: Vec<String>,
    }

    #[derive(Deserialize)]
    struct Put {
        why: String,
        pins: Vec<String>,
        put: String,
        expect: Vec<String>,
    }

    /// `<plugin> <side> <scope> <role> <on>`, as the table writes a pin.
    fn read(line: &str) -> Pin {
        let [name, side, scope, role, on] = line.split(' ').collect::<Vec<_>>()[..] else { panic!("{line}") };
        let scope = match scope.split_once(':') {
            Some(("workspace", id)) => Scope::Workspace(id.into()),
            Some((_, id)) => Scope::Session(id.into()),
            None => Scope::All,
        };
        let audience = Audience { scope, role: Some(role.to_owned()).filter(|role| role != "any") };
        Pin::plugin(name, serde_json::from_value(json!(side)).unwrap(), audience, on == "on")
    }

    #[test]
    fn the_rules_answer_the_shared_cases() {
        let text = include_str!("../tests/pin-cases.json");
        let cases: Cases = serde_json::from_str(text).unwrap();
        let home = |session: &str| cases.homes.get(session).cloned();
        let all = |lines: &[String]| Pins(lines.iter().map(|line| read(line)).collect());
        for case in &cases.shown {
            let here = case.here.to_string();
            let shown = all(&case.pins);
            let shown: Vec<_> = shown.shown(serde_json::from_str(&here).unwrap()).into_iter().cloned().collect();
            assert_eq!(Pins(shown), all(&case.expect), "{}", case.why);
        }
        for case in &cases.put {
            let mut pins = all(&case.pins);
            let pin = read(&case.put);
            pins.put(pin, Here { workspace: "none", ..Here::default() }, &home).unwrap();
            assert_eq!(pins, all(&case.expect), "{}", case.why);
        }
    }

    #[test]
    fn an_agent_gets_what_it_says_and_the_rest_stays() {
        const WORKER: &str = "roles.worker";
        let here = Here { session: Some("t1"), workspace: "w1", role: None };
        let mut pins = Pins(vec![read("cpu header workspace:w1 any on"), read("next composer all roles.lead on")]);
        let mut ask = |name, side: Option<Side>, reach, role: Option<&str>, used| {
            let role = role.map(|role| Some(role.to_owned()).filter(|role| role != "any"));
            pins.grant(Wish { name, side, has_view: true, reach, role, used, at: 7 }, here, &|_| None).map(|pin| Pin { since: None, ..pin })
        };
        let cpu = read("cpu header workspace:w1 any on").view;
        assert_eq!(ask("new", Some(Side::Footer), None, None, true), Err(Refused::Role), "agents use it, so it says whose");
        assert_eq!(ask("new", Some(Side::Footer), None, Some(WORKER), true), Ok(read("new footer workspace:w1 roles.worker on")), "for the workspace");
        assert_eq!(ask("next", Some(Side::SidebarRight), None, None, true), Ok(read("next sidebar_right all roles.lead on")), "moved, for whom it was");
        for reach in [None, Some(Span::All)] {
            assert_eq!(ask("done", Some(Side::Header), reach, None, false), Err(Refused::Taken(cpu.clone())), "the other would hide it, or it the other");
        }
        assert_eq!(ask("done", Some(Side::Header), Some(Span::Session), Some(WORKER), true), Ok(read("done header session:t1 any on")), "a session has one role");
        assert_eq!(ask("next", None, Some(Span::Workspace), None, true), Ok(read("next sidebar_right workspace:w1 roles.lead off")), "off here alone");
        assert_eq!(ask("gone", None, None, None, false), Err(Refused::NotPlaced));
        assert_eq!(pins.plugins(here), ["done"], "over the workspace's");
        assert_eq!(serde_json::to_value(&pins.0[1]).unwrap(), json!({"side": "sidebar_right", "scope": "all", "role": "roles.lead", "on": true, "weight": 1.0, "view": {"kind": "plugin", "name": "next"}}));
    }

    #[test]
    fn placed_again_it_stays_at_the_end_of_the_footer_the_user_dragged_it_to() {
        let mut pins = Pins(vec![Pin { end: true, ..read("cpu footer all any on") }, read("clock footer all any on")]);
        let here = Here { session: Some("t1"), workspace: "w1", role: None };
        let wish = Wish { name: "cpu", side: Some(Side::Footer), has_view: true, reach: Some(Span::All), role: None, used: false, at: 7 };
        assert!(pins.grant(wish, here, &|_| None).unwrap().end);
        assert_eq!(pins.plugins(here), ["cpu", "clock"], "neither hides the other");
        assert_eq!(serde_json::to_value(&pins.0[1]).unwrap().get("end"), None);
    }

    #[test]
    fn one_with_no_view_stands_in_the_background_and_the_latest_open_session_it_is_put_for_owns_it() {
        let layout = |tabs: &[&str]| serde_json::from_value::<Layout>(json!({ "workspaces": [{ "id": "w1", "name": "w", "tabs": tabs.iter().map(|id| json!({ "id": id })).collect::<Vec<_>>() }] })).unwrap();
        let both = layout(&["t1", "t2"]);
        let mut pins = Pins(vec![read("a header all any on")]);
        let mut put = |session, on: bool, reach, at| {
            let here = Here { session: Some(session), workspace: "w1", role: None };
            let pin = pins.grant(Wish { name: "mcp", side: on.then_some(Side::Header), has_view: false, reach: Some(reach), role: None, used: false, at }, here, &|_| None).unwrap();
            assert_eq!(pin.side, Side::Background, "beside any other, wherever it is put");
            (pins.plugins(here).len(), pins.owner(&both, "mcp").map(str::to_owned))
        };
        assert_eq!(put("t1", true, Span::All, 1), (2, None), "for everyone and no one's own");
        assert_eq!(put("t1", true, Span::Session, 2), (2, Some("t1".into())));
        assert_eq!(put("t2", true, Span::Session, 3), (2, Some("t2".into())));
        assert_eq!(put("t1", true, Span::Session, 4), (2, Some("t1".into())), "put there again");
        assert_eq!(pins.owner(&layout(&["t2"]), "mcp"), Some("t2"), "the other's tab is closed");
        assert_eq!(pins.on(), HashSet::from(["a".to_owned(), "mcp".to_owned()]));
        let open = |tabs: &[&str], begun: &[&str]| pins.open(&layout(tabs), |tab| begun.contains(&tab).then_some(None)).len();
        assert_eq!((open(&["t1"], &["t1"]), open(&["t1"], &[]), open(&[], &["t1"])), (2, 0, 0), "a tab, and a session begun in it");
    }
}
