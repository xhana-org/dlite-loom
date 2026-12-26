//! The sidebar's saved layout: workspaces (a working folder each) and the tabs under them.
//! A tab is an agent session or a plain terminal; its id is the session key, so a tab's session
//! never mixes with another's. Workers group under an agent tab; a terminal stands alone.
//! [`Places`] places the tabs agent sessions open: seats as worker tabs, and a new agent tab ([`TabPlaces`]).

mod pins;

pub use pins::{Audience, Here, Pin, Pins, Refused, Scope, Side, Wish};

use loom_contract::{SeatPlace, TabPlaces};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::PathBuf;

pub const MAX_WORKSPACES: usize = 64;
pub const MAX_TABS: usize = 16;
const MAX_NAME: usize = 48;
const MAX_ID: usize = 64;

/// What a tab runs.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum TabKind {
    /// A coding agent's session (ACP); the default.
    #[default]
    Agent,
    /// A shell in the workspace's folder, for running commands.
    Terminal,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Tab {
    #[serde(default)]
    pub kind: TabKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent: Option<String>,
    #[serde(default)]
    pub folded: bool,
    pub id: String,
    /// Tells a terminal from the others in its workspace; none for the first. An agent tab is known
    /// by its session.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub number: Option<u32>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Workspace {
    pub id: String,
    /// Its folder's name; empty when there is none to show.
    pub name: String,
    /// The folder its new shells start in and the Git screen reads. None: the home folder.
    #[serde(default)]
    pub folder: Option<PathBuf>,
    /// Terminals hidden under the header.
    #[serde(default)]
    pub collapsed: bool,
    #[serde(default)]
    pub tabs: Vec<Tab>,
    /// The tab shown when this workspace is picked.
    #[serde(default)]
    pub active: Option<String>,
    /// The key of the preset its new sessions follow; none: the layout's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Layout {
    #[serde(default)]
    pub workspaces: Vec<Workspace>,
    /// The workspace shown now.
    #[serde(default)]
    pub active: Option<String>,
    /// The key of the preset of every workspace that names none; none: the app's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
}

/// Ids name sessions and DOM keys, so they stay short and plain.
fn plain_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_ID
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn tidy_name(name: &str) -> String {
    let name: String = name.split_whitespace().collect::<Vec<_>>().join(" ");
    name.chars().filter(|c| !c.is_control()).take(MAX_NAME).collect()
}

impl Layout {
    /// The first run's layout: one workspace in the home folder with one tab.
    pub fn starter() -> Self {
        Self {
            workspaces: vec![Workspace {
                id: "w1".into(),
                name: std::env::home_dir()
                    .and_then(|home| home.file_name().map(|name| name.to_string_lossy().into_owned()))
                    .unwrap_or_default(),
                folder: None,
                collapsed: false,
                tabs: vec![Tab {
                    id: "t1".into(),
                    ..Default::default()
                }],
                active: Some("t1".into()),
                preset: None,
            }],
            active: Some("w1".into()),
            preset: None,
        }
    }

    /// Drops what the screen cannot show: bad or repeated ids (tab ids are unique across all
    /// workspaces, since each is a session key), entries past the limits, a folder that is not
    /// absolute, and picks that point nowhere. Empty: the starter layout.
    pub fn normalized(mut self) -> Self {
        let mut workspace_ids = HashSet::new();
        let mut tab_ids = HashSet::new();
        self.workspaces
            .retain(|w| plain_id(&w.id) && workspace_ids.insert(w.id.clone()));
        self.workspaces.truncate(MAX_WORKSPACES);
        for w in &mut self.workspaces {
            w.name = tidy_name(&w.name);
            if w.folder.as_ref().is_some_and(|f| !f.is_absolute()) {
                w.folder = None;
            }
            w.tabs
                .retain(|t| plain_id(&t.id) && tab_ids.insert(t.id.clone()));
            w.tabs.truncate(MAX_TABS);
            // Only a top-level agent tab in the same workspace owns workers; a terminal has none
            // and is no worker.
            let roots: HashSet<_> = w.tabs.iter()
                .filter(|t| t.parent.is_none() && t.kind == TabKind::Agent)
                .map(|t| t.id.clone()).collect();
            for t in &mut w.tabs {
                t.parent = t.parent.take().filter(|id| t.kind == TabKind::Agent && roots.contains(id));
            }
            let parents: HashSet<_> = w.tabs.iter().filter_map(|t| t.parent.clone()).collect();
            for t in &mut w.tabs {
                t.folded &= parents.contains(&t.id);
                t.number = t.number.filter(|n| *n > 1 && t.kind == TabKind::Terminal);
            }
            if !w
                .active
                .as_ref()
                .is_some_and(|a| w.tabs.iter().any(|t| &t.id == a))
            {
                w.active = w.tabs.first().map(|t| t.id.clone());
            }
        }
        if self.workspaces.is_empty() {
            return Self::starter();
        }
        if !self
            .active
            .as_ref()
            .is_some_and(|a| self.workspaces.iter().any(|w| &w.id == a))
        {
            self.active = self.workspaces.first().map(|w| w.id.clone());
        }
        self
    }

    /// Adds worker `id` under the top-level agent tab `parent`, after its last
    /// worker. `None` when there is no such parent or its workspace is full.
    pub fn add_worker(&mut self, parent: &str, id: &str) -> Option<()> {
        let w = self.workspaces.iter_mut().find(|w| w.tabs.iter().any(|t| t.id == parent))?;
        let owner = w.tabs.iter().find(|t| t.id == parent)?;
        if owner.parent.is_some() || owner.kind != TabKind::Agent || w.tabs.len() >= MAX_TABS || !plain_id(id) {
            return None;
        }
        let at = w.tabs.iter().rposition(|t| t.id == parent || t.parent.as_deref() == Some(parent))? + 1;
        w.tabs.insert(at, Tab { parent: Some(parent.to_owned()), id: id.to_owned(), ..Default::default() });
        if let Some(owner) = w.tabs.iter_mut().find(|t| t.id == parent) {
            owner.folded = false;
        }
        Some(())
    }

    /// Adds agent tab `id` to the workspace tab `near` is in, as the sidebar's + does: last.
    pub fn add_agent_tab(&mut self, near: &str, id: &str) -> Option<()> {
        let w = self.workspaces.iter_mut().find(|w| w.tabs.iter().any(|t| t.id == near))?;
        Self::append_agent(w, id)
    }

    fn append_agent(w: &mut Workspace, id: &str) -> Option<()> {
        if w.tabs.len() >= MAX_TABS || !plain_id(id) {
            return None;
        }
        w.tabs.push(Tab { id: id.to_owned(), ..Default::default() });
        Some(())
    }

    /// The preset new sessions of workspace `id` follow: its own, else the layout's (also with no `id`), each
    /// only while it is `there`; `None`: the app's.
    pub fn preset_of(&self, id: Option<&str>, there: impl Fn(&str) -> bool) -> Option<&str> {
        let own = id.and_then(|id| self.workspaces.iter().find(|w| w.id == id)?.preset.as_deref());
        own.filter(|key| there(key)).or(self.preset.as_deref().filter(|key| there(key)))
    }

    /// Points workspace `id`, or with none the whole layout, at preset `key`, or at none of its own. False
    /// when there is no such workspace.
    pub fn point(&mut self, id: Option<&str>, key: Option<String>) -> bool {
        match id {
            None => self.preset = key,
            Some(id) => match self.workspaces.iter_mut().find(|w| w.id == id) {
                Some(w) => w.preset = key,
                None => return false,
            },
        }
        true
    }

    /// The tabs of agent sessions, in every workspace.
    pub fn agent_tabs(&self) -> impl Iterator<Item = &str> {
        self.workspaces.iter().flat_map(|w| &w.tabs).filter(|t| t.kind == TabKind::Agent).map(|t| t.id.as_str())
    }

    /// Tab `id` and the workspace it is in.
    pub fn here(&self, id: &str) -> Option<Here<'_>> {
        self.workspaces.iter().find_map(|w| w.tabs.iter().find(|t| t.id == id).map(|t| Here { session: Some(&t.id), workspace: &w.id, role: None }))
    }

    /// The same for the session the user talks to about tab `id`: the one whose worker it is, or its own.
    pub fn root_of(&self, id: &str) -> Option<Here<'_>> {
        let tab = self.workspaces.iter().flat_map(|w| &w.tabs).find(|t| t.id == id)?;
        self.here(tab.parent.as_deref().unwrap_or(id))
    }

    /// The folder of the workspace tab `id` is in (None: the home folder, or no such tab).
    pub fn folder_of(&self, id: &str) -> Option<PathBuf> {
        self.workspaces.iter().find(|w| w.tabs.iter().any(|t| t.id == id))?.folder.clone()
    }

    /// Only the saved tabs omitted by this edit can be retired. Confirm the entire
    /// set before touching a session, including workers removed with their parent.
    pub fn retire(
        &self, removed: &[String], delete: bool,
        load: impl FnOnce() -> Result<Layout, &'static str>,
        delete_remote: impl FnOnce(&[&str]) -> Result<(), &'static str>,
        mut close: impl FnMut(&str) -> Result<(), &'static str>,
        mut end_terminal: impl FnMut(&str),
    ) -> Result<(), &'static str> {
        if removed.is_empty() { return Ok(()); }
        let saved = load()?.normalized();
        let kept: HashSet<_> = self.workspaces.iter().flat_map(|w| &w.tabs).map(|t| &t.id).collect();
        let gone: Vec<_> = saved.workspaces.iter().flat_map(|w| &w.tabs).filter(|t| !kept.contains(&t.id)).collect();
        if gone.len() != removed.len() || gone.iter().any(|t| !removed.contains(&t.id)) {
            return Err("STALE");
        }
        if delete {
            let agents: Vec<_> = gone.iter().filter(|t| t.kind == TabKind::Agent).map(|t| t.id.as_str()).collect();
            delete_remote(&agents)?;
        }
        for tab in gone {
            match tab.kind {
                TabKind::Agent => close(&tab.id)?,
                TabKind::Terminal => end_terminal(&tab.id),
            }
        }
        Ok(())
    }

    /// Removes worker or tab `id`; a removed top-level agent tab takes its workers with it, as in the sidebar.
    pub fn remove_tab(&mut self, id: &str) -> bool {
        let Some(w) = self.workspaces.iter_mut().find(|w| w.tabs.iter().any(|t| t.id == id)) else { return false };
        w.tabs.retain(|t| t.id != id && t.parent.as_deref() != Some(id));
        if w.active.as_deref() == Some(id) {
            w.active = w.tabs.first().map(|t| t.id.clone());
        }
        true
    }
}

/// One change to the saved layout: true when it applied.
pub type Edit<'a> = &'a mut dyn FnMut(&mut Layout) -> bool;

/// The tabs agent sessions open, in the saved layout. `change` reads the layout, applies the edit
/// and writes it back under the record's lock (`FULL` when the edit did not apply); the app wires it
/// to the file.
pub struct Places<C> {
    change: C,
}

impl<C> Places<C>
where
    C: Fn(Edit<'_>) -> Result<(), &'static str> + Send + Sync,
{
    pub fn new(change: C) -> Self {
        Places { change }
    }
}

impl<C> TabPlaces for Places<C>
where
    C: Fn(Edit<'_>) -> Result<(), &'static str> + Send + Sync,
{
    type Text = String;
    type Folder = PathBuf;

    /// A worker tab under the group's root, with a fresh id.
    fn place(&self, group: &str) -> Result<SeatPlace<String, PathBuf>, &'static str> {
        let tab = new_id().ok_or("FULL")?;
        let mut folder = None;
        (self.change)(&mut |layout| {
            folder = layout.folder_of(group);
            layout.add_worker(group, &tab).is_some()
        })?;
        Ok(SeatPlace { tab, folder })
    }

    fn execution(&self, workspace: &str, tab: &str) -> Result<SeatPlace<String, PathBuf>, &'static str> {
        let tab = tab.to_owned();
        let mut folder = None;
        (self.change)(&mut |layout| {
            if layout.workspaces.iter().any(|w| w.tabs.iter().any(|t| t.id == tab)) { return false; }
            let Some(w) = layout.workspaces.iter_mut().find(|w| w.id == workspace) else { return false };
            folder = w.folder.clone();
            Layout::append_agent(w, &tab).is_some()
        })?;
        Ok(SeatPlace { tab, folder })
    }

    fn new_tab(&self, near: &str) -> Result<String, &'static str> {
        let id = new_id().ok_or("FULL")?;
        (self.change)(&mut |layout| layout.add_agent_tab(near, &id).is_some())?;
        Ok(id)
    }

    fn remove(&self, tab: &str) {
        let _ = (self.change)(&mut |layout| layout.remove_tab(tab));
    }
}

/// A tab id no other tab has: 16 random bytes in hex.
fn new_id() -> Option<String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).ok()?;
    Some(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tab(id: &str) -> Tab {
        Tab {
            id: id.into(),
            ..Default::default()
        }
    }

    #[test]
    fn retirement_requires_the_exact_removed_group_and_keeps_local_tabs_on_remote_failure() {
        let mut old = Layout::starter();
        old.add_worker("t1", "worker").unwrap();
        old.workspaces[0].tabs.push(Tab { kind: TabKind::Terminal, ..tab("shell") });
        let mut next = old.clone();
        next.remove_tab("t1");
        let ids = ["t1".into(), "worker".into()];
        next.retire(&[], false, || panic!(), |_| panic!(), |_| panic!(), |_| panic!()).unwrap();
        for wrong in [vec!["t1".into()], vec!["t1".into(), "shell".into()]] {
            assert_eq!(next.retire(&wrong, true, || Ok(old.clone()), |_| panic!(), |_| panic!(), |_| panic!()), Err("STALE"));
        }
        assert_eq!(next.retire(&ids, true, || Ok(old.clone()), |group| { assert_eq!(group, ["t1", "worker"]); Err("DENIED") },
            |_| panic!(), |_| panic!()), Err("DENIED"));
        let mut closed = Vec::new();
        next.retire(&ids, false, || Ok(old), |_| panic!(), |id| { closed.push(id.to_owned()); Ok(()) }, |_| panic!()).unwrap();
        assert_eq!(closed, ids);
    }

    #[test]
    fn a_workspace_follows_its_own_preset_then_the_layouts_while_each_is_there() {
        let mut l = Layout::starter().normalized();
        assert_eq!(l.preset_of(Some("w1"), |_| true), None);
        assert!(l.point(None, Some("a".into())) && l.point(Some("w1"), Some("b".into())) && !l.point(Some("w9"), None));
        let l = l.normalized();
        assert_eq!((l.preset_of(Some("w1"), |_| true), l.preset_of(None, |_| true)), (Some("b"), Some("a")));
        assert_eq!(l.preset_of(Some("w1"), |key| key != "b"), Some("a"));
        assert_eq!(l.preset_of(Some("w1"), |_| false), None);
    }

    #[test]
    fn worker_links_stay_local_and_acyclic() {
        let mut layout = Layout::starter();
        for (id, parent) in [("worker", "t1"), ("missing", "other"), ("a", "b"), ("b", "a")] {
            layout.workspaces[0].tabs.push(Tab { parent: Some(parent.into()), ..tab(id) });
        }
        let normalized = layout.normalized();
        let tabs = &normalized.workspaces[0].tabs;
        assert_eq!(tabs[1].parent.as_deref(), Some("t1"));
        assert!(tabs[2..].iter().all(|t| t.parent.is_none()));
        assert_eq!(normalized.clone().normalized(), normalized);
    }

    #[test]
    fn an_empty_or_missing_file_starts_with_one_workspace_and_tab() {
        let layout: Layout = serde_json::from_str("{}").unwrap();
        let layout = layout.normalized();
        assert_eq!(layout, Layout::starter());
        if let Some(home) = std::env::home_dir() {
            if let Some(name) = home.file_name() {
                assert_eq!(layout.workspaces[0].name, name.to_string_lossy());
            }
        }
    }

    #[test]
    fn repeated_ids_bad_folders_and_dangling_picks_are_dropped() {
        let layout = Layout {
            workspaces: vec![
                Workspace {
                    id: "a".into(),
                    name: "  my\n  repo ".into(),
                    folder: Some("relative/dir".into()),
                    tabs: vec![tab("x"), tab("x"), tab("bad id"), tab("y")],
                    active: Some("gone".into()),
                    ..Default::default()
                },
                Workspace {
                    id: "a".into(),
                    ..Default::default()
                },
                // A tab id already used in another workspace would share its session.
                Workspace {
                    id: "b".into(),
                    tabs: vec![tab("y"), tab("z")],
                    ..Default::default()
                },
            ],
            active: Some("nowhere".into()),
            preset: None,
        }
        .normalized();
        let names: Vec<_> = layout.workspaces.iter().map(|w| w.name.as_str()).collect();
        assert_eq!(names, ["my repo", ""]);
        let a = &layout.workspaces[0];
        assert_eq!(a.folder, None);
        assert_eq!(
            a.tabs.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(),
            ["x", "y"]
        );
        assert_eq!(a.active.as_deref(), Some("x"));
        assert_eq!(
            layout.workspaces[1]
                .tabs
                .iter()
                .map(|t| t.id.as_str())
                .collect::<Vec<_>>(),
            ["z"]
        );
        assert_eq!(layout.active.as_deref(), Some("a"));
    }

    #[test]
    fn a_workspace_may_have_no_tabs_and_limits_hold() {
        let many = Layout {
            workspaces: (0..MAX_WORKSPACES + 8)
                .map(|i| Workspace {
                    id: format!("w{i}"),
                    tabs: (0..20).map(|t| tab(&format!("w{i}t{t}"))).collect(),
                    ..Default::default()
                })
                .chain([Workspace {
                    id: "empty".into(),
                    ..Default::default()
                }])
                .collect(),
            active: Some("w3".into()),
            preset: None,
        }
        .normalized();
        assert_eq!(many.workspaces.len(), MAX_WORKSPACES);
        assert!(many.workspaces.iter().all(|w| w.tabs.len() == MAX_TABS));
        assert_eq!(many.active.as_deref(), Some("w3"));

        let empty = Layout {
            workspaces: vec![Workspace {
                id: "e".into(),
                name: "x".repeat(100),
                ..Default::default()
            }],
            active: None,
            preset: None,
        }
        .normalized();
        assert!(empty.workspaces[0].tabs.is_empty() && empty.workspaces[0].active.is_none());
        assert_eq!(empty.workspaces[0].name.chars().count(), MAX_NAME);
    }

    #[test]
    fn workers_hang_only_under_agent_tabs_and_terminals_stand_alone() {
        let mut layout = Layout::starter();
        let tabs = &mut layout.workspaces[0].tabs;
        tabs.push(Tab { kind: TabKind::Terminal, ..tab("shell") });
        // A worker under a terminal, and a terminal posing as a worker.
        tabs.push(Tab { parent: Some("shell".into()), ..tab("lost") });
        tabs.push(Tab { kind: TabKind::Terminal, parent: Some("t1".into()), ..tab("cmd") });
        tabs.push(Tab { parent: Some("t1".into()), ..tab("worker") });
        // A number tells terminals apart; the first has none, and neither has an agent.
        for (id, number) in [("shell", 2), ("cmd", 1), ("worker", 3)] {
            tabs.iter_mut().find(|t| t.id == id).unwrap().number = Some(number);
        }
        let normalized = layout.normalized();
        let numbers: Vec<_> = normalized.workspaces[0].tabs.iter().filter_map(|t| Some((t.id.as_str(), t.number?))).collect();
        assert_eq!(numbers, [("shell", 2)]);
        let parent = |id: &str| normalized.workspaces[0].tabs.iter().find(|t| t.id == id).unwrap().parent.clone();
        assert_eq!((parent("lost"), parent("cmd"), parent("worker")), (None, None, Some("t1".into())));
        // A tab saved without a kind is an agent tab.
        let saved: Tab = serde_json::from_str(r#"{"id":"x"}"#).unwrap();
        assert_eq!(saved.kind, TabKind::Agent);
    }

    #[test]
    fn a_worker_joins_its_agent_after_the_last_worker_and_leaves_alone() {
        let mut layout = Layout::starter();
        layout.workspaces[0].tabs.push(Tab { kind: TabKind::Terminal, number: Some(2), ..tab("term") });
        layout.workspaces[0].tabs[0].folded = true;
        layout.add_worker("t1", "w-a").unwrap();
        layout.add_worker("t1", "w-b").unwrap();
        let tabs = &layout.workspaces[0].tabs;
        let order: Vec<&str> = tabs.iter().map(|t| t.id.as_str()).collect();
        assert_eq!(order, ["t1", "w-a", "w-b", "term"]);
        assert!(!tabs[0].folded && tabs[1].parent.as_deref() == Some("t1"));
        // Not under a worker or a terminal, not past the limit.
        assert!(layout.add_worker("w-a", "x").is_none() && layout.add_worker("term", "x").is_none());
        for n in 0..12 {
            layout.add_worker("t1", &format!("n{n}")).unwrap();
        }
        assert!(layout.add_worker("t1", "over").is_none());
        assert!(layout.remove_tab("w-a") && !layout.remove_tab("w-a"));
        assert!(!layout.workspaces[0].tabs.iter().any(|t| t.id == "w-a"));
        assert_eq!(layout.clone().normalized(), layout);
    }

    #[test]
    fn a_seat_is_placed_under_its_group_with_its_workspace_folder_and_removed() {
        let saved = std::sync::Mutex::new(Layout::starter());
        saved.lock().unwrap().workspaces[0].folder = Some(std::env::temp_dir());
        let seats = Places::new(|edit: Edit<'_>| if edit(&mut saved.lock().unwrap()) { Ok(()) } else { Err("FULL") });
        let place = seats.place("t1").unwrap();
        assert_eq!(place.folder, Some(std::env::temp_dir()));
        assert_eq!(place.tab.len(), 32);
        let parent = |id: &str| saved.lock().unwrap().workspaces[0].tabs.iter().find(|t| t.id == id).map(|t| t.parent.clone());
        assert_eq!(parent(&place.tab), Some(Some("t1".into())));
        assert_eq!(seats.place("nowhere"), Err("FULL"));
        seats.remove(&place.tab);
        assert_eq!(parent(&place.tab), None);
        // A session's new tab: as the + button adds one, last in its workspace.
        let next = seats.new_tab("t1").unwrap();
        assert_eq!(saved.lock().unwrap().workspaces[0].tabs.last().map(|t| t.id.clone()), Some(next.clone()));
        assert_eq!(parent(&next), Some(None));
        assert_eq!(seats.new_tab("nowhere"), Err("FULL"));
        let workspace = saved.lock().unwrap().workspaces[0].id.clone();
        let execution = seats.execution(&workspace, "r-test").unwrap();
        assert_eq!(seats.execution(&workspace, "r-test"), Err("FULL"));
        assert_eq!(execution.folder, Some(std::env::temp_dir()));
        assert_eq!(parent(&execution.tab), Some(None));
        assert_eq!(seats.execution("missing", "r-new"), Err("FULL"));
    }
}
