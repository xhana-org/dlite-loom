//! The sidebar's saved layout: workspaces (a working folder each) and the tabs under them.
//! A tab is an agent session or a plain terminal; its id is the session key, so a tab's session
//! never mixes with another's. Workers group under an agent tab; a terminal stands alone.
//! [`Places`] places the tabs agent sessions open: seats as worker tabs, and a session's next tab ([`TabPlaces`]).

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
    pub name: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Workspace {
    pub id: String,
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
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Layout {
    #[serde(default)]
    pub workspaces: Vec<Workspace>,
    /// The workspace shown now.
    #[serde(default)]
    pub active: Option<String>,
}

/// Ids name sessions and DOM keys, so they stay short and plain.
fn plain_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_ID
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn tidy_name(name: &str, fallback: impl FnOnce() -> String) -> String {
    let name: String = name.split_whitespace().collect::<Vec<_>>().join(" ");
    let name: String = name
        .chars()
        .filter(|c| !c.is_control())
        .take(MAX_NAME)
        .collect();
    if name.is_empty() { fallback() } else { name }
}

impl Layout {
    /// The first run's layout: one workspace in the home folder with one tab.
    pub fn starter() -> Self {
        Self {
            workspaces: vec![Workspace {
                id: "w1".into(),
                name: std::env::home_dir()
                    .and_then(|home| home.file_name().map(|name| name.to_string_lossy().into_owned()))
                    .unwrap_or_else(|| "홈".into()),
                folder: None,
                collapsed: false,
                tabs: vec![Tab {
                    id: "t1".into(),
                    name: "에이전트 1".into(),
                    ..Default::default()
                }],
                active: Some("t1".into()),
            }],
            active: Some("w1".into()),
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
        for (index, w) in self.workspaces.iter_mut().enumerate() {
            w.name = tidy_name(&w.name, || format!("작업 {}", index + 1));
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
            for (n, t) in w.tabs.iter_mut().enumerate() {
                t.folded &= parents.contains(&t.id);
                let stem = match t.kind { TabKind::Agent => "에이전트", TabKind::Terminal => "터미널" };
                t.name = tidy_name(&t.name, || format!("{stem} {}", n + 1));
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

    /// Adds worker `id` under the top-level agent tab `parent`, after its last worker, named `stem n`
    /// with the first free n. `None` when there is no such parent or its workspace is full.
    pub fn add_worker(&mut self, parent: &str, id: &str, stem: &str) -> Option<()> {
        let w = self.workspaces.iter_mut().find(|w| w.tabs.iter().any(|t| t.id == parent))?;
        let owner = w.tabs.iter().find(|t| t.id == parent)?;
        if owner.parent.is_some() || owner.kind != TabKind::Agent || w.tabs.len() >= MAX_TABS || !plain_id(id) {
            return None;
        }
        let at = w.tabs.iter().rposition(|t| t.id == parent || t.parent.as_deref() == Some(parent))? + 1;
        let name = (1..).map(|n| tidy_name(&format!("{stem} {n}"), String::new)).find(|n| !w.tabs.iter().any(|t| &t.name == n))?;
        w.tabs.insert(at, Tab { kind: TabKind::Agent, parent: Some(parent.to_owned()), folded: false, id: id.to_owned(), name });
        if let Some(owner) = w.tabs.iter_mut().find(|t| t.id == parent) {
            owner.folded = false;
        }
        Some(())
    }

    /// Adds agent tab `id` right after tab `after` (and its workers), under the same parent,
    /// named after it with the first number no tab there has.
    pub fn add_beside(&mut self, after: &str, id: &str) -> Option<()> {
        let w = self.workspaces.iter_mut().find(|w| w.tabs.iter().any(|t| t.id == after))?;
        if w.tabs.len() >= MAX_TABS || !plain_id(id) {
            return None;
        }
        let at = w.tabs.iter().rposition(|t| t.id == after || t.parent.as_deref() == Some(after))? + 1;
        let next = w.tabs.iter().find(|t| t.id == after)?;
        let parent = next.parent.clone();
        // `name 2` beside `name 2` is `name 3`, not `name 2 2`.
        let stem = match next.name.rsplit_once(' ') {
            Some((stem, n)) if !stem.is_empty() && n.parse::<u32>().is_ok() => stem.to_owned(),
            _ => next.name.clone(),
        };
        let name = (2..).map(|n| tidy_name(&format!("{stem} {n}"), String::new)).find(|n| !w.tabs.iter().any(|t| &t.name == n))?;
        w.tabs.insert(at, Tab { kind: TabKind::Agent, parent, folded: false, id: id.to_owned(), name });
        Some(())
    }

    /// The folder of the workspace tab `id` is in (None: the home folder, or no such tab).
    pub fn folder_of(&self, id: &str) -> Option<PathBuf> {
        self.workspaces.iter().find(|w| w.tabs.iter().any(|t| t.id == id))?.folder.clone()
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

    /// A worker tab named after `role` under the group's root, with a fresh id.
    fn place(&self, group: &str, role: &str) -> Result<SeatPlace<String, PathBuf>, &'static str> {
        let tab = new_id().ok_or("FULL")?;
        let mut folder = None;
        (self.change)(&mut |layout| {
            folder = layout.folder_of(group);
            layout.add_worker(group, &tab, role).is_some()
        })?;
        Ok(SeatPlace { tab, folder })
    }

    fn beside(&self, tab: &str) -> Result<String, &'static str> {
        let id = new_id().ok_or("FULL")?;
        (self.change)(&mut |layout| layout.add_beside(tab, &id).is_some())?;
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
            name: String::new(),
            ..Default::default()
        }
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
        }
        .normalized();
        let names: Vec<_> = layout.workspaces.iter().map(|w| w.name.as_str()).collect();
        assert_eq!(names, ["my repo", "작업 2"]);
        let a = &layout.workspaces[0];
        assert_eq!(a.folder, None);
        assert_eq!(
            a.tabs.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(),
            ["x", "y"]
        );
        assert_eq!(a.tabs[1].name, "에이전트 2");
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
        let normalized = layout.normalized();
        let parent = |id: &str| normalized.workspaces[0].tabs.iter().find(|t| t.id == id).unwrap().parent.clone();
        assert_eq!((parent("lost"), parent("cmd"), parent("worker")), (None, None, Some("t1".into())));
        // A tab saved without a kind is an agent tab.
        let saved: Tab = serde_json::from_str(r#"{"id":"x","name":"x"}"#).unwrap();
        assert_eq!(saved.kind, TabKind::Agent);
    }

    #[test]
    fn a_worker_joins_its_agent_after_the_last_worker_and_leaves_alone() {
        let mut layout = Layout::starter();
        layout.workspaces[0].tabs.push(Tab { kind: TabKind::Terminal, name: "터미널 1".into(), ..tab("term") });
        layout.workspaces[0].tabs[0].folded = true;
        layout.add_worker("t1", "w-a", "modeling").unwrap();
        layout.add_worker("t1", "w-b", "modeling").unwrap();
        let tabs = &layout.workspaces[0].tabs;
        let order: Vec<(&str, &str)> = tabs.iter().map(|t| (t.id.as_str(), t.name.as_str())).collect();
        assert_eq!(order, [("t1", "에이전트 1"), ("w-a", "modeling 1"), ("w-b", "modeling 2"), ("term", "터미널 1")]);
        assert!(!tabs[0].folded && tabs[1].parent.as_deref() == Some("t1"));
        // Not under a worker or a terminal, not past the limit.
        assert!(layout.add_worker("w-a", "x", "m").is_none() && layout.add_worker("term", "x", "m").is_none());
        for n in 0..12 {
            layout.add_worker("t1", &format!("n{n}"), "m").unwrap();
        }
        assert!(layout.add_worker("t1", "over", "m").is_none());
        assert!(layout.remove_tab("w-a") && !layout.remove_tab("w-a"));
        assert!(!layout.workspaces[0].tabs.iter().any(|t| t.id == "w-a"));
        assert_eq!(layout.clone().normalized(), layout);
    }

    #[test]
    fn a_seat_is_placed_under_its_group_with_its_workspace_folder_and_removed() {
        let saved = std::sync::Mutex::new(Layout::starter());
        saved.lock().unwrap().workspaces[0].folder = Some(std::env::temp_dir());
        let seats = Places::new(|edit: Edit<'_>| if edit(&mut saved.lock().unwrap()) { Ok(()) } else { Err("FULL") });
        let place = seats.place("t1", "worker").unwrap();
        assert_eq!(place.folder, Some(std::env::temp_dir()));
        assert_eq!(place.tab.len(), 32);
        let named = |id: &str| saved.lock().unwrap().workspaces[0].tabs.iter().find(|t| t.id == id).map(|t| (t.name.clone(), t.parent.clone()));
        assert_eq!(named(&place.tab), Some(("worker 1".into(), Some("t1".into()))));
        assert_eq!(seats.place("nowhere", "worker"), Err("FULL"));
        seats.remove(&place.tab);
        assert_eq!(named(&place.tab), None);
        // A session's next tab: right after it and its workers, named after it.
        let worker = seats.place("t1", "worker").unwrap().tab;
        let next = seats.beside("t1").unwrap();
        let ids: Vec<String> = saved.lock().unwrap().workspaces[0].tabs.iter().map(|t| t.id.clone()).collect();
        let at = |id: &str| ids.iter().position(|t| t == id).unwrap();
        assert_eq!(at(&next), at(&worker) + 1);
        // The starter tab is `에이전트 1`: its number gives way to the next free one.
        assert_eq!(saved.lock().unwrap().workspaces[0].tabs[0].name, "에이전트 1");
        assert_eq!(named(&next), Some(("에이전트 2".into(), None)));
        let again = seats.beside(&next).unwrap();
        assert_eq!(named(&again), Some(("에이전트 3".into(), None)), "not `에이전트 2 2`");
        assert_eq!(seats.beside("nowhere"), Err("FULL"));
    }
}
