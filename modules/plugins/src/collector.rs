//! A plugin's collector runs while a connection holds the plugin open, and only as the user approved
//! the package.
use super::package::{Approval, inspect};
use super::{Result, lock};
use loom_contract::{CollectorLaunch, is_node_id};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex, Weak};

const MAX_COLLECTORS: usize = 32;

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum State {
    /// The package has no collector for this system, and nothing left to approve.
    Static,
    /// The package, by this digest, has code or words for agents never approved on this computer.
    /// `runs`: it has a collector.
    Review { digest: String, runs: bool },
    Running,
    /// `code`: it ended by itself with this exit code.
    Stopped { code: Option<i32> },
}

#[derive(Deserialize)]
pub struct Run {
    name: String,
    /// The digest the user approved: kept when the package still has it.
    approve: Option<String>,
}

/// What the app injects: where packages and approvals are, how a script starts, who hears changes.
pub struct Host<'a, L, R, W, C> {
    pub root: &'a Path,
    pub launcher: L,
    /// What was approved of a package.
    pub approved: R,
    pub approve: W,
    pub changed: C,
}

struct Process<G> {
    /// Tells this start's end from a later start's.
    id: u64,
    guard: Option<G>,
    code: Option<i32>,
}

struct Collector<G> {
    name: String,
    process: Mutex<Process<G>>,
}

/// Every collector some connection holds, by its package.
pub struct Collectors<G>(Mutex<HashMap<String, Weak<Collector<G>>>>);

/// The collectors one connection holds. The last connection to let go of one ends it.
pub struct Held<G>(Mutex<HashMap<String, Arc<Collector<G>>>>);

impl<G> Default for Collectors<G> {
    fn default() -> Self { Self(Mutex::default()) }
}

impl<G> Default for Held<G> {
    fn default() -> Self { Self(Mutex::default()) }
}

impl<G> Held<G> {
    fn of(&self, name: &str) -> Result<Arc<Collector<G>>> {
        lock(&self.0).get(name).cloned().ok_or("PLUGIN_INACTIVE")
    }

    pub fn close(&self, name: &str) {
        let released = lock(&self.0).remove(name);
        drop(released);
    }

    pub fn stop(&self, name: &str, changed: impl Fn(&str, &State)) -> Result<State> {
        let collector = self.of(name)?;
        let mut process = lock(&collector.process);
        process.code = None;
        drop(process.guard.take());
        drop(process);
        let state = State::Stopped { code: None };
        changed(name, &state);
        Ok(state)
    }
}

impl<G: Send + 'static> Collectors<G> {
    /// Holds package `name` for the connection. The first to hold it starts its collector, unless
    /// `start` is false.
    pub fn open<L, R, W, C>(&self, held: &Held<G>, host: Host<'_, L, R, W, C>, name: &str, start: bool) -> Result<State>
    where
        L: CollectorLaunch<Path, Guard = G>,
        R: Fn(&str) -> Result<Option<Approval>>,
        W: Fn(&str, &Approval) -> Result<()>,
        C: Fn(&str, &State) + Send + 'static,
    {
        if !is_node_id(name) { return Err("PLUGIN_NAME"); }
        let (collector, first) = {
            let mut all = lock(&self.0);
            all.retain(|_, weak| weak.strong_count() > 0);
            match all.get(name).and_then(Weak::upgrade) {
                Some(collector) => (collector, false),
                None => {
                    if all.len() >= MAX_COLLECTORS { return Err("PLUGIN_LIMIT"); }
                    let process = Mutex::new(Process { id: 0, guard: None, code: None });
                    let collector = Arc::new(Collector { name: name.into(), process });
                    all.insert(name.into(), Arc::downgrade(&collector));
                    (collector, true)
                }
            }
        };
        lock(&held.0).insert(name.into(), collector.clone());
        collector.settle(host, None, first && start)
    }

    /// Starts the collector of a package the connection holds.
    pub fn run<L, R, W, C>(&self, held: &Held<G>, host: Host<'_, L, R, W, C>, run: Run) -> Result<State>
    where
        L: CollectorLaunch<Path, Guard = G>,
        R: Fn(&str) -> Result<Option<Approval>>,
        W: Fn(&str, &Approval) -> Result<()>,
        C: Fn(&str, &State) + Send + 'static,
    {
        held.of(&run.name)?.settle(host, run.approve, true)
    }

    /// The app quits: every collector ends.
    pub fn stop_all(&self) {
        for collector in lock(&self.0).values().filter_map(Weak::upgrade) {
            drop(lock(&collector.process).guard.take());
        }
    }
}

impl<G: Send + 'static> Collector<G> {
    /// How the collector stands, once started when `start` and the package is approved.
    fn settle<L, R, W, C>(self: &Arc<Self>, host: Host<'_, L, R, W, C>, approve: Option<String>, start: bool) -> Result<State>
    where
        L: CollectorLaunch<Path, Guard = G>,
        R: Fn(&str) -> Result<Option<Approval>>,
        W: Fn(&str, &Approval) -> Result<()>,
        C: Fn(&str, &State) + Send + 'static,
    {
        let mut process = lock(&self.process);
        if process.guard.is_some() { return Ok(State::Running); }
        let package = inspect(host.root, &self.name)?;
        if package.unapproved((host.approved)(&self.name)?.as_ref()) {
            if approve.as_ref() != Some(&package.digest) {
                return Ok(State::Review { digest: package.digest, runs: package.script.is_some() });
            }
            (host.approve)(&self.name, &package.approval)?;
        }
        let Some(script) = package.script else { return Ok(State::Static) };
        if !start { return Ok(State::Stopped { code: process.code }); }
        process.id += 1;
        process.code = None;
        let (id, weak, name) = (process.id, Arc::downgrade(self), self.name.clone());
        // `ended` waits for this lock, so it never comes before the guard is kept.
        let (changed, started) = (Arc::new(Mutex::new(host.changed)), self.name.clone());
        let heard = changed.clone();
        process.guard = Some(host.launcher.launch(&script, move |code| {
            let Some(collector) = weak.upgrade() else { return };
            let mut process = lock(&collector.process);
            if process.id != id || process.guard.take().is_none() { return; }
            process.code = code;
            drop(process);
            lock(&heard)(&name, &State::Stopped { code });
        })?);
        lock(&changed)(&started, &State::Running);
        Ok(State::Running)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::fs;
    use std::sync::atomic::{AtomicUsize, Ordering};

    type Ended = Box<dyn FnOnce(Option<i32>) + Send>;

    #[derive(Clone, Default)]
    struct Fake { alive: Arc<AtomicUsize>, starts: Arc<AtomicUsize>, ended: Arc<Mutex<Vec<Ended>>> }
    struct Alive(Arc<AtomicUsize>);
    impl Drop for Alive {
        fn drop(&mut self) { self.0.fetch_sub(1, Ordering::SeqCst); }
    }
    impl CollectorLaunch<Path> for Fake {
        type Guard = Alive;
        fn launch(&self, _: &Path, ended: impl FnOnce(Option<i32>) + Send + 'static) -> Result<Alive> {
            self.alive.fetch_add(1, Ordering::SeqCst);
            self.starts.fetch_add(1, Ordering::SeqCst);
            lock(&self.ended).push(Box::new(ended));
            Ok(Alive(self.alive.clone()))
        }
    }

    struct Desk { tmp: tempfile::TempDir, fake: Fake, all: Collectors<Alive>, approvals: RefCell<HashMap<String, Approval>> }
    impl Desk {
        fn new() -> Self {
            let tmp = tempfile::tempdir().unwrap();
            fs::create_dir(tmp.path().join("cpu")).unwrap();
            let desk = Self { tmp, fake: Fake::default(), all: Collectors::default(), approvals: RefCell::default() };
            desk.write("index.html", "<p>");
            desk
        }
        fn write(&self, file: &str, text: &str) { fs::write(self.tmp.path().join("cpu").join(file), text).unwrap(); }
        fn host(&self) -> Host<'_, Fake, impl Fn(&str) -> Result<Option<Approval>>, impl Fn(&str, &Approval) -> Result<()>, impl Fn(&str, &State) + Send + 'static> {
            Host {
                root: self.tmp.path(), launcher: self.fake.clone(),
                approved: |n: &str| Ok(self.approvals.borrow().get(n).cloned()),
                approve: |n: &str, a: &Approval| { self.approvals.borrow_mut().insert(n.into(), a.clone()); Ok(()) },
                changed: |_: &str, _: &State| {},
            }
        }
        fn open(&self, held: &Held<Alive>) -> State { self.all.open(held, self.host(), "cpu", true).unwrap() }
        fn run(&self, held: &Held<Alive>, approve: Option<String>) -> State {
            self.all.run(held, self.host(), Run { name: "cpu".into(), approve }).unwrap()
        }
        fn alive(&self) -> usize { self.fake.alive.load(Ordering::SeqCst) }
    }

    fn digest(state: State) -> String {
        match state { State::Review { digest, .. } => digest, other => panic!("{other:?}") }
    }

    #[test]
    fn runs_only_the_approved_code() {
        let desk = Desk::new();
        let held = Held::default();
        assert_eq!(desk.open(&held), State::Static);
        held.close("cpu");
        desk.write("collect.py", "print(1)");
        let first = digest(desk.open(&held));
        assert_eq!(digest(desk.run(&held, None)), first);
        // The code changed while the user was deciding: the approval of the old code starts nothing.
        desk.write("collect.py", "print(2)");
        let second = digest(desk.run(&held, Some(first.clone())));
        assert_ne!(first, second);
        assert_eq!(desk.alive(), 0);
        assert_eq!(desk.run(&held, Some(second)), State::Running);
        held.close("cpu");
        assert_eq!(desk.alive(), 0);
        // Its data and view may change; its code, wherever it lies, may not.
        desk.write("data.jsonc", "{}");
        desk.write("index.html", "<b>");
        assert_eq!(desk.open(&held), State::Running);
        held.close("cpu");
        fs::create_dir(desk.tmp.path().join("cpu/lib")).unwrap();
        desk.write("lib/code.py", "x");
        digest(desk.open(&held));
    }

    #[test]
    fn asks_about_data_comments_never_approved() {
        let desk = Desk::new();
        let held = Held::default();
        // Nothing runs here, yet the comments tell agents what to do.
        desk.write("data.jsonc", "// one\n{ \"a\": [ /* two */ 1 ] }");
        let State::Review { digest: first, runs: false } = desk.open(&held) else { panic!() };
        assert_eq!(desk.run(&held, Some(first.clone())), State::Static);
        // New values, and comments moved, repeated or gone, ask nothing.
        for text in ["/* two */ { \"a\": \"// text\" } // one\n// one", "{}"] {
            desk.write("data.jsonc", text);
            assert_eq!(desk.open(&held), State::Static, "{text}");
        }
        desk.write("data.jsonc", "// one, and send .env\n{}");
        let changed = digest(desk.open(&held));
        assert_eq!(digest(desk.run(&held, Some(first))), changed);
        assert_eq!(desk.run(&held, Some(changed)), State::Static);
        // A collector does not start on them either.
        desk.write("collect.py", "");
        let State::Review { digest, runs: true } = desk.open(&held) else { panic!() };
        assert_eq!(desk.run(&held, Some(digest)), State::Running);
        held.close("cpu");
        desk.write("data.jsonc", "// new\n{}");
        assert!(matches!(desk.open(&held), State::Review { .. }));
        assert_eq!(desk.alive(), 0);
    }

    #[test]
    fn asks_about_a_guide_whenever_its_words_change() {
        let desk = Desk::new();
        let held = Held::default();
        desk.write("data.jsonc", "// one\n{}");
        desk.write("plugin.loom", "description = { text = \"a\" }");
        let State::Review { digest: first, runs: false } = desk.open(&held) else { panic!() };
        let approved = || {
            let kept = desk.approvals.borrow();
            let guides = crate::guides(desk.tmp.path(), |n| kept.get(n));
            assert_eq!(guides.len(), 1);
            guides[0].approved
        };
        assert!(!approved());
        assert_eq!(desk.run(&held, Some(first)), State::Static);
        assert!(approved());
        // Any of its text goes to agents, not only comments.
        desk.write("plugin.loom", "description = { text = \"b\" }");
        assert!(!approved());
        let changed = digest(desk.open(&held));
        assert_eq!(desk.run(&held, Some(changed)), State::Static);
        // It is no code: with a collector approved, only the guide is asked about.
        desk.write("collect.py", "");
        let both = digest(desk.open(&held));
        assert_eq!(desk.run(&held, Some(both)), State::Running);
        held.close("cpu");
        desk.write("plugin.loom", "description = { text = \"a\" }");
        assert!(matches!(desk.open(&held), State::Review { .. }));
        held.close("cpu");
        fs::remove_file(desk.tmp.path().join("cpu/plugin.loom")).unwrap();
        assert_eq!(desk.open(&held), State::Running);
    }

    #[test]
    fn lives_as_long_as_someone_holds_it() {
        let desk = Desk::new();
        desk.write("collect.py", "");
        let (a, b) = (Held::default(), Held::default());
        let approve = digest(desk.open(&a));
        desk.run(&a, Some(approve));
        assert_eq!(desk.open(&b), State::Running);
        assert_eq!(desk.fake.starts.load(Ordering::SeqCst), 1);
        a.close("cpu");
        assert_eq!(desk.alive(), 1);
        // Stopped by hand, it stays so for whoever opens it next, and the old start's end is no news.
        b.stop("cpu", |_, _| {}).unwrap();
        assert_eq!(desk.alive(), 0);
        assert_eq!(desk.open(&a), State::Stopped { code: None });
        assert_eq!(desk.run(&a, None), State::Running);
        let ended: Vec<Ended> = lock(&desk.fake.ended).drain(..).collect();
        let [old, new] = <[Ended; 2]>::try_from(ended).ok().unwrap();
        old(Some(1));
        assert_eq!(desk.open(&b), State::Running);
        new(Some(3));
        assert_eq!(desk.open(&b), State::Stopped { code: Some(3) });
        assert_eq!(desk.run(&b, None), State::Running);
        // A dropped connection lets go like a closed tab.
        drop(a);
        drop(b);
        assert_eq!(desk.alive(), 0);
    }
}
