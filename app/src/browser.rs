//! Web pages in the preview pane: one child webview per web tab, laid over the pane's content area
//! of the main window. The screen says the whole of what should stand there ([`web_sync`]): which
//! tabs, on what, where, and which of them show. One worker here brings the native webviews to the
//! latest word, in order, so one the screen no longer wants never stays: not when it was still being
//! made, not when a step failed, and not when the screen itself loaded again ([`page_started`]).
//! Reported back are the address a page moved to, its title, and the user going into it.
//!
//! A page here never gets the app's IPC: the capability covers the main webview only. The worker runs
//! off the main thread, where a webview must not be made (WebView2 deadlocks there).

use loom_storage_io::AppData;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::{Mutex, MutexGuard, PoisonError};
use tauri::{Emitter, LogicalPosition, LogicalSize, Manager, Rect, Url, Webview, WebviewBuilder, WebviewUrl};

fn lock<T>(of: &Mutex<T>) -> MutexGuard<'_, T> {
    of.lock().unwrap_or_else(PoisonError::into_inner)
}

/// A name the screen gave (a tab's or its page's), safe in a webview's label.
fn named(id: &str) -> bool {
    !id.is_empty() && id.len() <= 96 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Only web addresses load: no files, no app pages, no other schemes.
fn web_url(raw: &str) -> Result<Url, &'static str> {
    let url = Url::parse(raw.trim()).map_err(|_| "LINK")?;
    if matches!(url.scheme(), "http" | "https") && url.has_host() { Ok(url) } else { Err("LINK") }
}

/// Where a webview goes, in the window's logical pixels (the screen's CSS pixels).
#[derive(Deserialize, Clone, Copy, PartialEq, Debug)]
pub struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl Bounds {
    fn rect(self) -> Rect {
        Rect {
            position: LogicalPosition::new(self.x, self.y).into(),
            size: LogicalSize::new(self.width.max(1.0), self.height.max(1.0)).into(),
        }
    }

    /// The same size, out of the window's sight: where a webview is made.
    fn away(self) -> Self {
        Self { x: -32000.0, y: -32000.0, ..self }
    }
}

/// A web tab as the screen wants it.
#[derive(Deserialize, Clone, PartialEq, Debug)]
pub struct Tab {
    id: String,
    url: String,
    /// Rises each time the screen sends the tab to `url`. A page moving by itself is no visit.
    visit: u32,
    bounds: Bounds,
    visible: bool,
}

/// A webview's name: the load of the screen it was made for, and its tab there. Tabs are numbered from
/// one again on each load.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Debug)]
struct Key {
    page: String,
    id: String,
}

impl Key {
    fn label(&self) -> String {
        format!("web-{}-{}", self.page, self.id)
    }
}

/// What the screen last said, and whether the worker is on it.
#[derive(Default)]
struct Wanted {
    /// The load of the screen that speaks now; none until it first does.
    page: Option<String>,
    /// The one before it, whose late word no longer counts.
    gone: Option<String>,
    revision: u64,
    tabs: Vec<Tab>,
    /// Rises with every change.
    turn: u64,
    busy: bool,
}

impl Wanted {
    /// Takes the screen's word unless a later one, or a later load, was heard.
    fn hear(&mut self, page: &str, revision: u64, tabs: Vec<Tab>) -> bool {
        if self.gone.as_deref() == Some(page) {
            return false;
        }
        if self.page.as_deref() != Some(page) {
            self.gone = self.page.replace(page.to_owned());
        } else if revision <= self.revision {
            return false;
        }
        self.revision = revision;
        self.tabs = tabs;
        self.turn += 1;
        true
    }

    /// The screen is loading anew: nothing it wanted stands.
    fn restart(&mut self) {
        if let Some(page) = self.page.take() {
            self.gone = Some(page);
        }
        self.tabs.clear();
        self.turn += 1;
    }

    fn list(&self) -> Vec<(Key, Tab)> {
        let Some(page) = &self.page else { return Vec::new() };
        self.tabs.iter().map(|tab| (Key { page: page.clone(), id: tab.id.clone() }, tab.clone())).collect()
    }
}

/// A webview as the worker left it.
#[derive(Clone, Copy, PartialEq, Debug)]
struct Laid {
    visit: u32,
    bounds: Bounds,
    visible: bool,
}

/// What the worker does to a webview.
trait Native {
    /// Makes it on `url`, showing at `bounds`.
    fn make(&self, key: &Key, url: &str, bounds: Bounds) -> Result<(), String>;
    fn go(&self, key: &Key, url: &str) -> Result<(), String>;
    fn place(&self, key: &Key, bounds: Bounds) -> Result<(), String>;
    fn show(&self, key: &Key, visible: bool) -> Result<(), String>;
    fn close(&self, key: &Key);
}

/// Brings `laid` to `wanted`: what should not show goes first. Stops once `stale` says a later word came,
/// which the caller then brings about. A webview a step failed on is closed, never left standing;
/// the next word makes it again.
fn settle(native: &impl Native, laid: &mut BTreeMap<Key, Laid>, wanted: &[(Key, Tab)], stale: impl Fn() -> bool) {
    laid.retain(|key, _| {
        let keep = wanted.iter().any(|(k, _)| k == key);
        if !keep {
            native.close(key);
        }
        keep
    });
    let (shown, hidden): (Vec<_>, Vec<_>) = wanted.iter().partition(|(_, tab)| tab.visible);
    for (key, tab) in hidden.into_iter().chain(shown) {
        if stale() {
            return;
        }
        if let Err(e) = lay(native, laid, key, tab, &stale) {
            eprintln!("web tab {}: {e}", tab.id);
            laid.remove(key);
            native.close(key);
        }
    }
}

fn lay(native: &impl Native, laid: &mut BTreeMap<Key, Laid>, key: &Key, tab: &Tab, stale: &impl Fn() -> bool) -> Result<(), String> {
    if !tab.visible {
        // One never shown is made when it first is.
        if let Some(at) = laid.get_mut(key).filter(|at| at.visible) {
            native.show(key, false)?;
            at.visible = false;
        }
        return Ok(());
    }
    if !laid.contains_key(key) {
        // Making one takes a while and it shows at once, so it is made out of sight and comes in only if still wanted.
        let bounds = tab.bounds.away();
        native.make(key, &tab.url, bounds)?;
        laid.insert(key.clone(), Laid { visit: tab.visit, bounds, visible: true });
        if stale() {
            return Ok(());
        }
    }
    let Some(at) = laid.get_mut(key) else { return Ok(()) };
    if at.visit != tab.visit {
        native.go(key, &tab.url)?;
        at.visit = tab.visit;
    }
    if at.bounds != tab.bounds {
        native.place(key, tab.bounds)?;
        at.bounds = tab.bounds;
    }
    if !at.visible {
        native.show(key, true)?;
        at.visible = true;
    }
    Ok(())
}

/// The web tabs of the main window.
#[derive(Default)]
pub struct Webs {
    wanted: Mutex<Wanted>,
    /// The worker's alone.
    laid: Mutex<BTreeMap<Key, Laid>>,
}

/// Starts the worker unless it is on it already.
fn work(app: &tauri::AppHandle) {
    if std::mem::replace(&mut lock(&app.state::<Webs>().wanted).busy, true) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let webs = app.state::<Webs>();
        let mut laid = lock(&webs.laid);
        loop {
            let (turn, wanted) = { let w = lock(&webs.wanted); (w.turn, w.list()) };
            settle(&app, &mut laid, &wanted, || lock(&webs.wanted).turn != turn);
            let mut now = lock(&webs.wanted);
            if now.turn == turn {
                now.busy = false;
                return;
            }
        }
    });
}

/// What should stand in the main window now, all of it: a web tab left out is closed. `page` names the
/// load of the screen that speaks and `revision` rises with each word, so one overtaken on the way is dropped.
#[tauri::command]
pub async fn web_sync(app: tauri::AppHandle, page: String, revision: u64, tabs: Vec<Tab>) -> Result<(), &'static str> {
    if !named(&page) || tabs.iter().any(|tab| !named(&tab.id)) {
        return Err("ARGS");
    }
    if lock(&app.state::<Webs>().wanted).hear(&page, revision, tabs) {
        work(&app);
    }
    Ok(())
}

/// The main window's page starts loading, again or for the first time: the web tabs of the last one go.
pub fn page_started(app: &tauri::AppHandle) {
    lock(&app.state::<Webs>().wanted).restart();
    work(app);
}

/// What a page reports to the screen: the address it moved to, or its new title.
#[derive(Serialize, Clone)]
struct Moved {
    id: String,
    url: Option<String>,
    title: Option<String>,
}

/// Tells the screen, unless it loaded again since the webview was made.
fn tell(app: &tauri::AppHandle, key: &Key, event: &str, what: impl Serialize + Clone) {
    if lock(&app.state::<Webs>().wanted).page.as_ref() == Some(&key.page) {
        let _ = app.emit_to("main", event, what);
    }
}

fn report(app: &tauri::AppHandle, key: &Key, url: Option<String>, title: Option<String>) {
    tell(app, key, "web-moved", Moved { id: key.id.clone(), url, title });
}

fn find(app: &tauri::AppHandle, key: &Key) -> Result<Webview, String> {
    app.get_webview(&key.label()).ok_or_else(|| "GONE".to_owned())
}

fn said(e: impl std::fmt::Display) -> String {
    e.to_string()
}

impl Native for tauri::AppHandle {
    fn make(&self, key: &Key, url: &str, bounds: Bounds) -> Result<(), String> {
        let url = web_url(url)?;
        let window = self.get_window("main").ok_or("WINDOW")?;
        let (moved, titled, opened) = (self.clone(), self.clone(), self.clone());
        let (moved_key, titled_key, opened_key) = (key.clone(), key.clone(), key.clone());
        let builder = WebviewBuilder::new(key.label(), WebviewUrl::External(url))
            // The main webview's: one browser process, and signing in to a site lasts.
            .data_directory(AppData::webview(&self.path().app_local_data_dir().map_err(said)?))
            // The page goes anywhere on the web; anything else (files, custom schemes) stays put.
            .on_navigation(|to| matches!(to.scheme(), "http" | "https"))
            // WebKit also checks subframe requests. Only the main document owns the tab address.
            .on_page_load(move |_, page| {
                if matches!(page.event(), tauri::webview::PageLoadEvent::Started)
                    && matches!(page.url().scheme(), "http" | "https")
                {
                    report(&moved, &moved_key, Some(page.url().to_string()), None);
                }
            })
            .on_document_title_changed(move |_, title| report(&titled, &titled_key, None, Some(title)))
            // A page's new window opens in the same tab.
            .on_new_window(move |to, _| {
                if let Ok(webview) = find(&opened, &opened_key) {
                    let _ = webview.navigate(to);
                }
                tauri::webview::NewWindowResponse::Deny
            });
        let Rect { position, size } = bounds.rect();
        let webview = window.add_child(builder, position, size).map_err(said)?;
        report_focus(&webview, self.clone(), key.clone());
        Ok(())
    }

    fn go(&self, key: &Key, url: &str) -> Result<(), String> {
        find(self, key)?.navigate(web_url(url)?).map_err(said)
    }

    fn place(&self, key: &Key, bounds: Bounds) -> Result<(), String> {
        find(self, key)?.set_bounds(bounds.rect()).map_err(said)
    }

    fn show(&self, key: &Key, visible: bool) -> Result<(), String> {
        let webview = find(self, key)?;
        if visible { webview.show() } else { webview.hide() }.map_err(said)
    }

    fn close(&self, key: &Key) {
        if let Ok(webview) = find(self, key) {
            let _ = webview.close();
        }
    }
}

/// Tells the screen each time the user goes into the page: focus in a webview of its own is no event
/// in the main one.
#[cfg(windows)]
fn report_focus(webview: &Webview, app: tauri::AppHandle, key: Key) {
    let _ = webview.with_webview(move |platform| {
        let heard = webview2_com::FocusChangedEventHandler::create(Box::new(move |_, _| {
            tell(&app, &key, "web-focused", &key.id);
            Ok(())
        }));
        let mut token = 0;
        // SAFETY: called on the webview's own thread with its live controller, which keeps the handler.
        let _ = unsafe { platform.controller().add_GotFocus(&heard, &mut token) };
    });
}
#[cfg(not(windows))]
fn report_focus(_: &Webview, _: tauri::AppHandle, _: Key) {}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub enum Step {
    Back,
    Forward,
    Reload,
}

/// The page's own history steps, and reloading it.
#[tauri::command]
pub async fn web_step(app: tauri::AppHandle, id: String, step: Step) -> Result<(), &'static str> {
    let page = lock(&app.state::<Webs>().wanted).page.clone().ok_or("GONE")?;
    let webview = find(&app, &Key { page, id }).map_err(|_| "GONE")?;
    match step {
        Step::Back => webview.eval("history.back()"),
        Step::Forward => webview.eval("history.forward()"),
        Step::Reload => webview.reload(),
    }
    .map_err(|_| "WEBVIEW")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::{Cell, RefCell};

    /// The webviews there are: what each is on, and where it shows (`None`: hidden).
    #[derive(Default)]
    struct Screen {
        there: RefCell<BTreeMap<String, (String, Option<f64>)>>,
        /// The step that fails.
        broken: Cell<&'static str>,
        /// Heard while a webview is being made.
        meanwhile: RefCell<Option<Box<dyn FnOnce()>>>,
    }

    impl Screen {
        fn change(&self, step: &str, key: &Key, change: impl FnOnce(&mut (String, Option<f64>))) -> Result<(), String> {
            if self.broken.get() == step {
                return Err(step.to_owned());
            }
            change(self.there.borrow_mut().get_mut(&key.id).ok_or("GONE")?);
            Ok(())
        }
        /// The tabs in the window's sight.
        fn seen(&self) -> Vec<String> {
            self.there.borrow().iter().filter(|(_, (_, x))| x.is_some_and(|x| x >= 0.0)).map(|(id, _)| id.clone()).collect()
        }
        fn count(&self) -> usize {
            self.there.borrow().len()
        }
    }

    impl Native for Screen {
        fn make(&self, key: &Key, url: &str, bounds: Bounds) -> Result<(), String> {
            if let Some(heard) = self.meanwhile.take() {
                heard();
            }
            self.there.borrow_mut().insert(key.id.clone(), (url.to_owned(), Some(bounds.x)));
            Ok(())
        }
        fn go(&self, key: &Key, url: &str) -> Result<(), String> {
            self.change("go", key, |w| w.0 = url.to_owned())
        }
        fn place(&self, key: &Key, bounds: Bounds) -> Result<(), String> {
            self.change("place", key, |w| if w.1.is_some() { w.1 = Some(bounds.x) })
        }
        fn show(&self, key: &Key, visible: bool) -> Result<(), String> {
            self.change("show", key, |w| w.1 = visible.then_some(5.0))
        }
        fn close(&self, key: &Key) {
            self.there.borrow_mut().remove(&key.id);
        }
    }

    fn tab(id: &str, visible: bool) -> Tab {
        Tab { id: id.into(), url: "https://a.example/".into(), visit: 1, bounds: Bounds { x: 5.0, y: 0.0, width: 9.0, height: 9.0 }, visible }
    }

    /// The worker's loop, without its thread.
    fn run(screen: &Screen, wanted: &Mutex<Wanted>, laid: &mut BTreeMap<Key, Laid>) {
        loop {
            let (turn, list) = { let w = lock(wanted); (w.turn, w.list()) };
            settle(screen, laid, &list, || lock(wanted).turn != turn);
            if lock(wanted).turn == turn {
                return;
            }
        }
    }

    #[test]
    fn a_tab_hidden_or_closed_while_it_is_made_never_shows() {
        for (last, left) in [(vec![tab("a", false)], 1), (vec![], 0)] {
            let (screen, wanted, mut laid) = (Screen::default(), std::rc::Rc::new(Mutex::new(Wanted::default())), BTreeMap::new());
            lock(&wanted).hear("p", 1, vec![tab("a", true)]);
            let later = wanted.clone();
            screen.meanwhile.replace(Some(Box::new(move || { lock(&later).hear("p", 2, last); })));
            run(&screen, &wanted, &mut laid);
            assert!(screen.seen().is_empty());
            assert_eq!((screen.count(), laid.len()), (left, left));
        }
    }

    #[test]
    fn webviews_follow_the_last_word() {
        let (screen, wanted, mut laid) = (Screen::default(), Mutex::new(Wanted::default()), BTreeMap::new());
        let mut say = |revision, tabs| { let heard = lock(&wanted).hear("p", revision, tabs); run(&screen, &wanted, &mut laid); heard };
        say(1, vec![tab("a", true), tab("b", false)]);
        assert_eq!((screen.seen(), screen.count()), (vec!["a".to_owned()], 1), "one never shown is not made");
        say(2, vec![tab("a", false), tab("b", true)]);
        assert_eq!((screen.seen(), screen.count()), (vec!["b".to_owned()], 2));
        assert!(!say(1, vec![tab("a", true)]), "an overtaken word");
        assert_eq!(screen.seen(), ["b"]);
        // The page moved by itself: only a new visit takes it elsewhere.
        screen.there.borrow_mut().get_mut("b").unwrap().0 = "https://moved.example/".into();
        say(3, vec![Tab { bounds: Bounds { x: 7.0, ..tab("b", true).bounds }, ..tab("b", true) }]);
        assert_eq!(screen.there.borrow()["b"], ("https://moved.example/".to_owned(), Some(7.0)));
        assert_eq!(screen.count(), 1, "one left out is closed");
        say(4, vec![Tab { visit: 2, ..tab("b", true) }]);
        assert_eq!(screen.there.borrow()["b"].0, "https://a.example/");
    }

    #[test]
    fn a_webview_a_step_failed_on_does_not_stay() {
        let (screen, wanted, mut laid) = (Screen::default(), Mutex::new(Wanted::default()), BTreeMap::new());
        let mut say = |revision, tabs| { lock(&wanted).hear("p", revision, tabs); run(&screen, &wanted, &mut laid); };
        say(1, vec![tab("a", true)]);
        screen.broken.set("show");
        say(2, vec![tab("a", false)]);
        assert_eq!(screen.count(), 0);
        screen.broken.set("");
        say(3, vec![tab("a", true)]);
        assert_eq!(screen.seen(), ["a"], "and is made again");
    }

    #[test]
    fn a_screen_loaded_again_leaves_nothing_of_the_last() {
        let (screen, wanted, mut laid) = (Screen::default(), Mutex::new(Wanted::default()), BTreeMap::new());
        lock(&wanted).hear("p1", 9, vec![tab("v1", true)]);
        run(&screen, &wanted, &mut laid);
        lock(&wanted).restart();
        run(&screen, &wanted, &mut laid);
        assert_eq!((screen.count(), laid.len()), (0, 0));
        assert!(!lock(&wanted).hear("p1", 10, vec![tab("v1", true)]), "its late word");
        assert!(lock(&wanted).hear("p2", 1, vec![tab("v1", true)]));
        run(&screen, &wanted, &mut laid);
        assert_eq!(laid.keys().map(Key::label).collect::<Vec<_>>(), ["web-p2-v1"]);
    }

    #[test]
    fn names_and_addresses() {
        assert!(named("t1-3"));
        assert!(!named("../x"));
        assert!(!named(""));
        assert!(web_url("https://example.com/a?b").is_ok());
        assert!(web_url("file:///C:/x").is_err());
        assert!(web_url("javascript:alert(1)").is_err());
        assert!(web_url("http://").is_err());
    }
}
