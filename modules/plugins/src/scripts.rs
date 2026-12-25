//! The processes of plugins' scripts: one for each script, for as long as its manifest says, or one for each
//! request; and the letters waiting for them. Whether a script should run is read and acted on in one place,
//! one at a time (`settle`): what it goes by is never older than what was done before.
use super::{Manifest, Result, Shelf, While, lock};
use loom_contract::{PluginDesk, PluginLetter, ScriptEnd, ScriptLaunch};
use serde::Serialize;
use std::collections::{BTreeSet, HashMap, HashSet, VecDeque};
use std::path::Path;
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};
use std::sync::{Arc, Condvar, Mutex, PoisonError, Weak};
use std::time::{Duration, Instant};

/// Letters one plugin leaves waiting; more are refused.
const MAX_LETTERS: usize = 64;

pub type Letter = PluginLetter<String, Vec<String>>;
/// What a script answers, or why it could not.
pub type Said = std::result::Result<String, String>;
type Env = Vec<(String, String)>;

/// How a plugin stands.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct State {
    /// The user was told of it and let it run.
    pub known: bool,
    /// Why its manifest cannot be read.
    pub problem: Option<&'static str>,
    pub scripts: Vec<ScriptState>,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct ScriptState {
    pub run: String,
    #[serde(rename = "while")]
    pub when: While,
    pub running: bool,
    /// It ended by itself with this exit code.
    pub code: Option<i32>,
    /// It could not be started.
    pub failed: bool,
}

/// Where plugins are placed.
#[derive(Clone, Default)]
pub struct Placed {
    /// Those some pin has on, for anyone.
    pub on: HashSet<String>,
    /// Those of them an open session has.
    pub open: HashSet<String>,
}

/// What scripts go by, as it is when asked, and who hears of them. The app injects it.
pub struct World {
    /// The plugins the user was told of and let run.
    pub known: Box<dyn Fn() -> BTreeSet<String> + Send + Sync>,
    pub placed: Box<dyn Fn() -> Placed + Send + Sync>,
    /// The session (its tab) that owns a plugin.
    pub owner: Box<dyn Fn(&str) -> Option<String> + Send + Sync>,
    /// A new credential for a script to act as its plugin, and the variables that carry it.
    pub identity: Box<dyn Fn() -> Option<(String, Env)> + Send + Sync>,
    /// Hears of a plugin some script of which started or ended.
    pub changed: Box<dyn Fn(&str) + Send + Sync>,
    /// Takes a script's answer back: the plugin, whom it answers, and what it says.
    pub answer: Box<dyn Fn(&str, &str, Said) + Send + Sync>,
}

/// A process: of a plugin's script, and of one request when it runs for that.
#[derive(Clone, PartialEq, Eq, Hash)]
struct Key {
    plugin: String,
    run: String,
    call: Option<u64>,
}

struct Process<G> {
    credential: String,
    guard: Option<G>,
    code: Option<i32>,
    failed: bool,
}

type Shared<G> = Arc<Mutex<Process<G>>>;

struct Live<G> {
    /// One that ended by itself stays while it is wanted, so it is not started again.
    processes: HashMap<Key, Shared<G>>,
    /// The plugins the user stopped.
    halted: HashSet<String>,
    calls: u64,
}

/// Every script that runs. A script's process is the plugin's, whichever sessions reach it.
pub struct Scripts<L: ScriptLaunch<Path>> {
    shelf: Shelf,
    launcher: L,
    world: World,
    live: Mutex<Live<L::Guard>>,
    viewers: Mutex<HashMap<String, Weak<Viewer>>>,
    letters: Mutex<HashMap<String, VecDeque<Letter>>>,
    arrived: Condvar,
    signal: SyncSender<()>,
    signalled: Mutex<Option<Receiver<()>>>,
}

/// Someone has a view open. When the last lets go, the scripts are settled.
struct Viewer(SyncSender<()>);

impl Drop for Viewer {
    fn drop(&mut self) { let _ = self.0.try_send(()); }
}

/// The views one connection has open.
#[derive(Default)]
pub struct Held(Mutex<HashMap<String, Arc<Viewer>>>);

impl Held {
    pub fn close(&self, name: &str) {
        let released = lock(&self.0).remove(name);
        drop(released);
    }
}

impl<L> Scripts<L>
where
    L: ScriptLaunch<Path, Text = String> + Send + Sync + 'static,
    L::Guard: Send + 'static,
{
    pub fn new(shelf: Shelf, launcher: L, world: World) -> Self {
        let live = Live { processes: HashMap::new(), halted: HashSet::new(), calls: 0 };
        // One waiting says it for any number.
        let (signal, signalled) = sync_channel(1);
        Self {
            shelf, launcher, world, live: Mutex::new(live), viewers: Mutex::default(), letters: Mutex::default(),
            arrived: Condvar::new(), signal, signalled: Mutex::new(Some(signalled)),
        }
    }

    /// Settles now and after each `soon`, on a thread of its own.
    pub fn start(self: &Arc<Self>) {
        let Some(signalled) = lock(&self.signalled).take() else { return };
        self.soon();
        let all = Arc::downgrade(self);
        let _ = std::thread::Builder::new().name("plugin-scripts".into()).spawn(move || {
            while signalled.recv().is_ok() {
                let Some(all) = all.upgrade() else { return };
                all.settle();
            }
        });
    }

    /// Something scripts go by has changed.
    pub fn soon(&self) {
        let _ = self.signal.try_send(());
    }

    /// Holds plugin `name`'s view open for the connection.
    pub fn view(self: &Arc<Self>, held: &Held, name: &str) -> State {
        let mut viewers = lock(&self.viewers);
        viewers.retain(|_, viewer| viewer.strong_count() > 0);
        let viewer = viewers.get(name).and_then(Weak::upgrade).unwrap_or_else(|| Arc::new(Viewer(self.signal.clone())));
        viewers.insert(name.to_owned(), Arc::downgrade(&viewer));
        drop(viewers);
        let before = lock(&held.0).insert(name.to_owned(), viewer);
        drop(before);
        self.settle();
        self.state(name)
    }

    fn wanted(&self, name: &str, when: While, placed: &Placed) -> bool {
        match when {
            While::View => lock(&self.viewers).get(name).is_some_and(|viewer| viewer.strong_count() > 0),
            While::Placed => placed.open.contains(name),
            While::App => placed.on.contains(name),
            While::Call => false,
        }
    }

    /// Starts and ends scripts so that those run that should as things are now.
    pub fn settle(self: &Arc<Self>) {
        let mut moved = BTreeSet::new();
        let mut ended = Vec::new();
        {
            let mut live = lock(&self.live);
            // Read under the same lock it is acted on.
            let (known, placed) = ((self.world.known)(), (self.world.placed)());
            let mut wanted = HashSet::new();
            for name in self.shelf.names().into_iter().filter(|name| known.contains(name)) {
                match self.shelf.manifest(&name) {
                    Ok(manifest) => wanted.extend(manifest.scripts.into_iter().filter(|s| self.wanted(&name, s.when, &placed))
                        .map(|s| Key { plugin: name.clone(), run: s.run, call: None })),
                    // Half edited: what runs goes on.
                    Err(_) => wanted.extend(live.processes.keys().filter(|key| key.plugin == name).cloned()),
                }
            }
            // One that answers a request ends with its answer.
            let gone: Vec<_> = live.processes.keys().filter(|key| key.call.is_none() && !wanted.contains(*key)).cloned().collect();
            for key in gone {
                ended.extend(live.processes.remove(&key));
                moved.insert(key.plugin);
            }
            for key in wanted {
                if live.processes.contains_key(&key) || live.halted.contains(&key.plugin) { continue; }
                if !live.processes.keys().any(|other| other.plugin == key.plugin && other.call.is_none()) {
                    // What waited was for a process that is no more.
                    lock(&self.letters).remove(&key.plugin);
                }
                moved.insert(key.plugin.clone());
                let (all, name) = (Arc::downgrade(self), key.plugin.clone());
                let process = self.run(&key, Vec::new(), None, move |itself, _| {
                    // Ended by the app, whoever did it tells.
                    if let Some(all) = all.upgrade().filter(|_| itself) { (all.world.changed)(&name); }
                });
                live.processes.insert(key, process);
            }
        }
        for process in ended { drop(lock(&process).guard.take()); }
        for name in moved { (self.world.changed)(&name); }
    }

    /// Starts the process `key` names, with its plugin's `.env`, then `more`, then what it acts by. `over` hears
    /// how it ended, and whether by itself.
    fn run(&self, key: &Key, more: Env, input: Option<&str>, over: impl FnOnce(bool, ScriptEnd<String>) + Send + 'static) -> Shared<L::Guard> {
        let folder = self.shelf.root().join(&key.plugin);
        let process = Arc::new(Mutex::new(Process { credential: String::new(), guard: None, code: None, failed: true }));
        let Some((credential, own)) = (self.world.identity)() else { return process };
        let env: Env = self.shelf.env(&folder).into_iter().chain(more).chain(own).collect();
        // The end waits for this lock, and so does the script's first call: neither comes before the guard is kept.
        let mut kept = lock(&process);
        kept.credential = credential;
        let ending = process.clone();
        kept.guard = self.launcher.launch(&folder, &key.run, &env, input, move |end| {
            let mut process = lock(&ending);
            let itself = process.guard.take().is_some();
            if itself { process.code = end.code; }
            drop(process);
            over(itself, end);
        }).ok();
        kept.failed = kept.guard.is_none();
        drop(kept);
        process
    }

    /// Ends what runs of plugin `name` until the user starts it again.
    pub fn stop(&self, name: &str) -> State {
        let running: Vec<_> = {
            let mut live = lock(&self.live);
            live.halted.insert(name.to_owned());
            live.processes.iter().filter(|(key, _)| key.plugin == name).map(|(_, process)| process.clone()).collect()
        };
        for process in running {
            let mut process = lock(&process);
            process.code = None;
            drop(process.guard.take());
        }
        (self.world.changed)(name);
        self.state(name)
    }

    /// Runs what should run of plugin `name`, also what ended or was stopped.
    pub fn resume(self: &Arc<Self>, name: &str) -> State {
        {
            let mut live = lock(&self.live);
            live.halted.remove(name);
            live.processes.retain(|key, process| key.plugin != name || lock(process).guard.is_some());
        }
        self.settle();
        (self.world.changed)(name);
        self.state(name)
    }

    /// The app quits: every script ends.
    pub fn stop_all(&self) {
        let running: Vec<_> = lock(&self.live).processes.drain().collect();
        for (_, process) in running { drop(lock(&process).guard.take()); }
    }

    pub fn state(&self, name: &str) -> State {
        let (manifest, problem) = match self.shelf.manifest(name) {
            Ok(manifest) => (manifest, None),
            Err(why) => (Manifest::default(), Some(why)),
        };
        let live = lock(&self.live);
        let scripts = manifest.scripts.into_iter().map(|s| {
            let of: Vec<_> = live.processes.iter().filter(|(key, _)| key.plugin == name && key.run == s.run).map(|(_, process)| lock(process)).collect();
            let (running, failed) = (of.iter().any(|p| p.guard.is_some()), of.iter().any(|p| p.failed));
            ScriptState { run: s.run, when: s.when, running, code: of.iter().find_map(|p| p.code), failed }
        }).collect();
        State { known: (self.world.known)().contains(name), problem, scripts }
    }

    /// The plugin whose running script holds `credential`.
    pub fn caller(&self, credential: &str) -> Option<String> {
        if credential.is_empty() { return None; }
        let running: Vec<_> = lock(&self.live).processes.iter().map(|(key, process)| (key.plugin.clone(), process.clone())).collect();
        running.into_iter().find_map(|(name, process)| {
            let process = lock(&process);
            (process.guard.is_some() && process.credential == credential).then_some(name)
        })
    }

    /// Hands `letter` to plugin `name`: runs the script that answers requests, or leaves it for a running one to
    /// receive.
    fn deliver(self: &Arc<Self>, name: &str, letter: Letter) -> Result<()> {
        if !(self.world.known)().contains(name) { return Err("PLUGIN_OFF"); }
        if let (Some(script), Some(reply_to)) = (self.shelf.manifest(name)?.call(), &letter.reply_to) {
            let mut live = lock(&self.live);
            live.calls += 1;
            let key = Key { plugin: name.to_owned(), run: script.run.clone(), call: Some(live.calls) };
            let (all, own, reply_to) = (Arc::downgrade(self), key.clone(), reply_to.clone());
            let files = vec![("XHANA_FILES".to_owned(), letter.files.join("\n"))];
            let process = self.run(&key, files, Some(&letter.text), move |_, end| {
                let Some(all) = all.upgrade() else { return };
                lock(&all.live).processes.remove(&own);
                (all.world.answer)(&own.plugin, &reply_to, said(end));
            });
            if lock(&process).failed { return Err("PLUGIN_RUN"); }
            live.processes.insert(key, process);
            return Ok(());
        }
        let runs = lock(&self.live).processes.iter().any(|(key, process)| key.plugin == name && lock(process).guard.is_some());
        if !runs { return Err("PLUGIN_OFF"); }
        let mut letters = lock(&self.letters);
        let waiting = letters.entry(name.to_owned()).or_default();
        if waiting.len() >= MAX_LETTERS { return Err("BUSY"); }
        waiting.push_back(letter);
        self.arrived.notify_all();
        Ok(())
    }

    /// The next letter for plugin `name`, waited for up to `limit`.
    pub fn receive(&self, name: &str, limit: Duration) -> Option<Letter> {
        let until = Instant::now() + limit;
        let mut letters = lock(&self.letters);
        loop {
            if let Some(letter) = letters.get_mut(name).and_then(VecDeque::pop_front) { return Some(letter); }
            let left = until.checked_duration_since(Instant::now())?;
            letters = self.arrived.wait_timeout(letters, left).unwrap_or_else(PoisonError::into_inner).0;
        }
    }
}

/// What a script that ran for one request answers: what it printed, or, when it failed, how it says it did.
fn said(end: ScriptEnd<String>) -> Said {
    if end.code == Some(0) { return Ok(end.out); }
    let how = end.code.map_or("The script was ended.".to_owned(), |code| format!("The script failed with exit code {code}."));
    let why = if end.err.trim().is_empty() { end.out } else { end.err };
    Err(format!("{how}\n{}", why.trim()).trim_end().to_owned())
}

/// The scripts as those who write to plugins know them.
pub struct Desk<L: ScriptLaunch<Path>>(pub Arc<Scripts<L>>);

impl<L> PluginDesk for Desk<L>
where
    L: ScriptLaunch<Path, Text = String> + Send + Sync + 'static,
    L::Guard: Send + 'static,
{
    type Text = String;
    type Files = Vec<String>;

    fn deliver(&self, plugin: &str, letter: Letter) -> Result<()> {
        self.0.deliver(plugin, letter)
    }

    fn owner(&self, plugin: &str) -> Option<String> {
        (self.0.world.owner)(plugin)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::Desk as Room0;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::mpsc;

    type Ended = Box<dyn FnOnce(ScriptEnd<String>) + Send>;
    /// A script started: its line, its variables, what it was given and how to end it.
    struct Start { run: String, env: Env, input: Option<String>, end: Ended }

    #[derive(Clone, Default)]
    struct Fake { alive: Arc<AtomicUsize>, starts: Arc<Mutex<Vec<Start>>> }
    struct Alive(Arc<AtomicUsize>);
    impl Drop for Alive {
        fn drop(&mut self) { self.0.fetch_sub(1, Ordering::SeqCst); }
    }
    impl ScriptLaunch<Path> for Fake {
        type Text = String;
        type Guard = Alive;
        fn launch(&self, _: &Path, run: &str, env: &[(String, String)], input: Option<&str>, ended: impl FnOnce(ScriptEnd<String>) + Send + 'static) -> Result<Alive> {
            self.alive.fetch_add(1, Ordering::SeqCst);
            lock(&self.starts).push(Start { run: run.into(), env: env.to_vec(), input: input.map(str::to_owned), end: Box::new(ended) });
            Ok(Alive(self.alive.clone()))
        }
    }

    struct Room { desk: Room0, fake: Fake, all: Arc<Scripts<Fake>>, known: Arc<Mutex<BTreeSet<String>>>, placed: Arc<Mutex<Placed>>, answers: mpsc::Receiver<(String, Said)> }
    impl Room {
        fn new(manifest: &str) -> Self {
            let desk = Room0::new();
            desk.write("cpu", "plugin.toml", manifest);
            let fake = Fake::default();
            let known = Arc::new(Mutex::new(BTreeSet::from(["cpu".to_owned()])));
            let placed: Arc<Mutex<Placed>> = Arc::default();
            let (tx, answers) = mpsc::channel();
            let next = AtomicUsize::new(0);
            let world = World {
                known: Box::new({ let known = known.clone(); move || lock(&known).clone() }),
                placed: Box::new({ let placed = placed.clone(); move || lock(&placed).clone() }),
                owner: Box::new(|_| None),
                identity: Box::new(move || {
                    let id = format!("id{}", next.fetch_add(1, Ordering::SeqCst));
                    Some((id.clone(), vec![("ID".to_owned(), id)]))
                }),
                changed: Box::new(|_| {}),
                answer: Box::new(move |_, to, said| { let _ = tx.send((to.to_owned(), said)); }),
            };
            let all = Arc::new(Scripts::new(desk.shelf.clone(), fake.clone(), world));
            Self { desk, fake, all, known, placed, answers }
        }
        fn settle(&self, on: bool, open: bool) -> Vec<String> {
            let set = |there: bool| there.then(|| "cpu".to_owned()).into_iter().collect();
            *lock(&self.placed) = Placed { on: set(on), open: set(open) };
            self.all.settle();
            self.running()
        }
        fn state(&self) -> State { self.all.state("cpu") }
        fn running(&self) -> Vec<String> { self.state().scripts.into_iter().filter(|s| s.running).map(|s| s.run).collect() }
        fn alive(&self) -> usize { self.fake.alive.load(Ordering::SeqCst) }
        /// Ends the script started last.
        fn end(&self, code: Option<i32>, out: &str, err: &str) {
            let start = lock(&self.fake.starts).pop().unwrap();
            (start.end)(ScriptEnd { code, out: out.into(), err: err.into() });
        }
    }

    const ALL: &str = r#"{ "scripts": [{ "run": "v", "while": "view" }, { "run": "p", "while": "placed" }, { "run": "a", "while": "app" }, { "run": "c", "while": "call" }] }"#;
    const ONE: &str = r#"{ "scripts": [{ "run": "p", "while": "placed" }] }"#;

    #[test]
    fn each_script_runs_while_its_manifest_says() {
        let room = Room::new(ALL);
        assert!(room.settle(false, false).is_empty());
        assert_eq!(room.settle(true, false), ["a"], "placed, with none of its sessions open");
        assert_eq!(room.settle(true, true), ["p", "a"]);
        let (one, two) = (Held::default(), Held::default());
        for held in [&one, &two] { room.all.view(held, "cpu"); }
        assert_eq!(room.running(), ["v", "p", "a"]);
        assert_eq!(lock(&room.fake.starts).len(), 3, "one process each, however many sessions and views");
        let released = lock(&room.all.signalled).take().unwrap();
        one.close("cpu");
        assert!(released.try_recv().is_err());
        // A dropped connection lets go like a closed view.
        drop(two);
        released.try_recv().unwrap();
        assert_eq!(room.settle(true, true), ["p", "a"]);
        assert!(room.settle(false, false).is_empty());
        assert_eq!(room.alive(), 0);
    }

    #[test]
    fn two_who_settle_at_once_leave_what_the_later_state_asks() {
        // The first reads that the plugin is placed and is held up there while it is taken away and settled again.
        let desk = Room0::new();
        desk.write("cpu", "plugin.toml", ONE);
        let (reading, read) = mpsc::channel();
        let (go, wait) = mpsc::channel::<()>();
        let (open, held) = (Arc::new(Mutex::new(true)), Mutex::new(Some(wait)));
        let now = open.clone();
        let fake = Fake::default();
        let world = World {
            known: Box::new(|| BTreeSet::from(["cpu".to_owned()])),
            placed: Box::new(move || {
                let placed = if *lock(&now) { HashSet::from(["cpu".to_owned()]) } else { HashSet::new() };
                let first = lock(&held).take();
                if let Some(wait) = first { reading.send(()).unwrap(); wait.recv().unwrap(); }
                Placed { on: placed.clone(), open: placed }
            }),
            owner: Box::new(|_| None), identity: Box::new(|| Some(("id".into(), Vec::new()))), changed: Box::new(|_| {}), answer: Box::new(|_, _, _| {}),
        };
        let all = Arc::new(Scripts::new(desk.shelf.clone(), fake.clone(), world));
        let settle = || { let all = all.clone(); std::thread::spawn(move || all.settle()) };
        let first = settle();
        read.recv().unwrap();
        *lock(&open) = false;
        let second = settle();
        std::thread::sleep(Duration::from_millis(50));
        go.send(()).unwrap();
        first.join().unwrap();
        second.join().unwrap();
        assert_eq!(fake.alive.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn nothing_runs_before_the_user_knows_of_it_and_editing_asks_nothing() {
        let room = Room::new(ALL);
        let known = std::mem::take(&mut *lock(&room.known));
        assert!(room.settle(true, true).is_empty() && !room.state().known);
        *lock(&room.known) = known;
        assert_eq!(room.settle(true, true).len(), 2);
        room.desk.write("cpu", "plugin.toml", "{ broken");
        assert_eq!(room.state().problem, Some("PLUGIN_MANIFEST"));
        room.settle(true, true);
        assert_eq!(room.alive(), 2, "half edited, what runs goes on");
        room.desk.write("cpu", "plugin.toml", ONE);
        assert_eq!(room.settle(true, true), ["p"]);
        assert_eq!((room.alive(), room.state().known), (1, true));
    }

    #[test]
    fn one_that_ended_or_was_stopped_waits_for_the_user() {
        let room = Room::new(ONE);
        room.settle(true, true);
        room.end(Some(3), "", "");
        assert!(room.settle(true, true).is_empty());
        assert_eq!(room.state().scripts[0].code, Some(3));
        room.all.resume("cpu");
        assert_eq!(room.running(), ["p"]);
        room.all.stop("cpu");
        assert_eq!(room.alive(), 0);
        room.end(Some(1), "", "");
        assert_eq!(room.state().scripts[0].code, None, "the app ended it: its code is no news");
        assert!(room.settle(false, false).is_empty() && room.settle(true, true).is_empty(), "stopped, it stays so");
        room.all.resume("cpu");
        assert_eq!(room.running(), ["p"]);
        room.all.stop_all();
        assert_eq!(room.alive(), 0);
    }

    #[test]
    fn a_script_acts_as_its_plugin_only_while_it_runs() {
        let room = Room::new(ONE);
        room.desk.write("cpu", ".env", "KEY=1\nID=theirs");
        room.settle(true, true);
        let env = lock(&room.fake.starts)[0].env.clone();
        assert_eq!(env.first().unwrap(), &("KEY".to_owned(), "1".to_owned()));
        assert_eq!(env.last().unwrap(), &("ID".to_owned(), "id0".to_owned()), "its own word on who it is comes last");
        assert_eq!(room.all.caller("id0").as_deref(), Some("cpu"));
        assert!(room.all.caller("").is_none() && room.all.caller("id9").is_none());
        room.settle(false, false);
        assert!(room.all.caller("id0").is_none());
    }

    fn letter(text: &str) -> Letter {
        Letter { reply_to: Some("kiwi".into()), text: text.into(), files: vec!["a".into(), "b".into()] }
    }

    #[test]
    fn letters_wait_for_a_running_script() {
        let room = Room::new(ONE);
        let give = |text: &str| room.all.deliver("cpu", letter(text));
        assert_eq!(give("x"), Err("PLUGIN_OFF"));
        room.settle(true, true);
        for n in 0..MAX_LETTERS { give(&n.to_string()).unwrap(); }
        assert_eq!(give("more"), Err("BUSY"));
        assert_eq!(room.all.receive("cpu", Duration::ZERO).unwrap().text, "0", "the oldest first");
        room.settle(false, false);
        room.settle(true, true);
        assert!(room.all.receive("cpu", Duration::ZERO).is_none(), "a new process does not get the old one's");
        let first = serde_json::to_value(letter("hi")).unwrap();
        assert_eq!(first, serde_json::json!({ "replyTo": "kiwi", "text": "hi", "files": ["a", "b"] }), "as its script reads it");
    }

    #[test]
    fn one_that_answers_runs_for_each_request_like_any_other_process() {
        let room = Room::new(ALL);
        let ask = |text: &str| room.all.deliver("cpu", letter(text)).unwrap();
        ask("one");
        ask("two");
        {
            let starts = lock(&room.fake.starts);
            assert_eq!((starts[0].run.as_str(), starts[0].input.as_deref(), starts[1].input.as_deref()), ("c", Some("one"), Some("two")));
            assert!(starts[0].env.contains(&("XHANA_FILES".to_owned(), "a\nb".to_owned())));
        }
        assert_eq!((room.running(), room.all.caller("id1").as_deref()), (vec!["c".to_owned()], Some("cpu")));
        room.settle(false, false);
        assert_eq!(room.alive(), 2, "where it is placed ends none of them");
        let answered = |code, out, err| { room.end(code, out, err); room.answers.try_recv().unwrap() };
        assert_eq!(answered(Some(0), "", "noise"), ("kiwi".to_owned(), Ok(String::new())), "nothing is an answer too");
        assert_eq!(answered(Some(2), "x", "broke\n"), ("kiwi".to_owned(), Err("The script failed with exit code 2.\nbroke".to_owned())));
        assert!(room.running().is_empty() && room.all.caller("id1").is_none() && lock(&room.all.live).processes.is_empty());
        // Stopped by the user, whoever asked is told.
        ask("three");
        room.all.stop("cpu");
        assert_eq!(room.alive(), 0);
        assert_eq!(answered(None, "", ""), ("kiwi".to_owned(), Err("The script was ended.".to_owned())));
    }
}
