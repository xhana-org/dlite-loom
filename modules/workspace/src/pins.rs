//! The views pinned around the chat: where each stands and which sessions it is for. What a session shows is
//! what its agent reads, and this record alone says so (`Pins::shown`). The screens draw by the same rules
//! (`ui/shared/state/pinRules.ts`), held to them by `tests/pin-cases.json`. Panel sizes are each device's own.
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// Where a pinned view stands. The names are the agents' too (`xhana place-plugin`).
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Side {
    /// Above the chat.
    Header,
    /// Below the chat.
    Footer,
    /// The line above the input box.
    Composer,
    /// The column right of the chat, which stacks any number.
    SidebarRight,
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
    /// What it shows, as the screens write it.
    pub view: Value,
}

fn one() -> f64 {
    1.0
}

impl Pin {
    pub fn plugin(name: &str, side: Side, audience: Audience, on: bool) -> Self {
        Self { side, audience, on, weight: one(), view: json!({ "kind": "plugin", "name": name }) }
    }

    /// The plugin it shows, when it shows one.
    pub fn name(&self) -> Option<&str> {
        self.view["name"].as_str().filter(|_| self.view["kind"] == "plugin")
    }
}

/// How far a plugin reaches, as an agent says it.
#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub enum Reach {
    Session,
    Workspace,
    All,
}

/// What an agent asks of a plugin. What it leaves out stays as it was where the agent works.
pub struct Wish<'a> {
    pub name: &'a str,
    /// Where to; none: off.
    pub side: Option<Side>,
    pub reach: Option<Reach>,
    /// For which role; `Some(None)`: any.
    pub role: Option<Option<String>>,
    /// Agents use it, so it says for which role.
    pub used: bool,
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
        held.iter().copied().filter(|pin| stands(pin) && (pin.side == Side::SidebarRight || first(pin, &|p| p.side == pin.side && stands(p)))).collect()
    }

    /// The plugins `here` shows, which its agent reads.
    pub fn plugins(&self, here: Here) -> Vec<String> {
        self.shown(here).into_iter().filter_map(Pin::name).map(str::to_owned).collect()
    }

    /// Places a plugin, or turns it off, as an agent asks.
    pub fn grant(&mut self, wish: Wish, here: Here, home: &dyn Fn(&str) -> Option<String>) -> Result<Pin, Refused> {
        let said = |p: &&Pin| wish.role.as_ref().is_none_or(|role| p.audience.role.is_none() || p.audience.role == *role);
        let ours = self.0.iter().filter(|p| p.name() == Some(wish.name) && p.audience.scope.holds(here)).filter(said);
        let last = ours.min_by_key(|p| (!p.on, p.audience.width())).filter(|p| p.on || wish.side.is_some());
        let side = wish.side.or(last.map(|p| p.side)).ok_or(Refused::NotPlaced)?;
        let scope = match (wish.reach, last) {
            (Some(Reach::All), _) => Scope::All,
            (Some(Reach::Session), _) => Scope::Session(here.session.unwrap_or_default().to_owned()),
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
        let pin = Pin::plugin(wish.name, side, Audience { scope, role }, wish.side.is_some());
        self.put(pin.clone(), here, home).map(|()| pin).map_err(Refused::Taken)
    }

    /// Puts `pin` for its audience. The last word holds: what was said of its view for any of them goes. One
    /// on is refused where `here` shows another view that would hide it or be hidden: `Err` is that view.
    fn put(&mut self, pin: Pin, here: Here, home: &dyn Fn(&str) -> Option<String>) -> Result<(), Value> {
        let here = Here { role: pin.audience.role.as_deref(), ..here };
        let rival = |p: &&Pin| p.side == pin.side && p.view != pin.view && p.audience.width() <= pin.audience.width();
        if let Some(there) = self.shown(here).into_iter().find(rival).filter(|_| pin.on && pin.side != Side::SidebarRight) {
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
        let mut ask = |name, side, reach, role: Option<&str>, used| {
            let role = role.map(|role| Some(role.to_owned()).filter(|role| role != "any"));
            pins.grant(Wish { name, side, reach, role, used }, here, &|_| None)
        };
        let cpu = read("cpu header workspace:w1 any on").view;
        assert_eq!(ask("new", Some(Side::Footer), None, None, true), Err(Refused::Role), "agents use it, so it says whose");
        assert_eq!(ask("new", Some(Side::Footer), None, Some(WORKER), true), Ok(read("new footer workspace:w1 roles.worker on")), "for the workspace");
        assert_eq!(ask("next", Some(Side::SidebarRight), None, None, true), Ok(read("next sidebar_right all roles.lead on")), "moved, for whom it was");
        for reach in [None, Some(Reach::All)] {
            assert_eq!(ask("done", Some(Side::Header), reach, None, false), Err(Refused::Taken(cpu.clone())), "the other would hide it, or it the other");
        }
        assert_eq!(ask("done", Some(Side::Header), Some(Reach::Session), Some(WORKER), true), Ok(read("done header session:t1 any on")), "a session has one role");
        assert_eq!(ask("next", None, Some(Reach::Workspace), None, true), Ok(read("next sidebar_right workspace:w1 roles.lead off")), "off here alone");
        assert_eq!(ask("gone", None, None, None, false), Err(Refused::NotPlaced));
        assert_eq!(pins.plugins(here), ["done"], "over the workspace's");
        assert_eq!(serde_json::to_value(&pins.0[1]).unwrap(), json!({"side": "sidebar_right", "scope": "all", "role": "roles.lead", "on": true, "weight": 1.0, "view": {"kind": "plugin", "name": "next"}}));
    }
}
