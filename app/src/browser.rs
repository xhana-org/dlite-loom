//! Web pages in the preview pane: one child webview per web tab, laid over the pane's content area
//! of the main window. The screen owns where it sits and when it shows; here are only the native
//! webview and what it reports back (the address it moved to, its title, and the user going into it).
//!
//! A page here never gets the app's IPC: the capability covers the main webview only. Commands are
//! async so a webview is never made on the main thread (WebView2 deadlocks there).

use serde::{Deserialize, Serialize};
use tauri::{Emitter, LogicalPosition, LogicalSize, Manager, Rect, Url, Webview, WebviewBuilder, WebviewUrl};

/// The webview's label: one per web tab, named by the screen.
fn label(id: &str) -> Result<String, &'static str> {
    let ok = !id.is_empty() && id.len() <= 96 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if ok { Ok(format!("web-{id}")) } else { Err("ARGS") }
}

/// Only web addresses load: no files, no app pages, no other schemes.
fn web_url(raw: &str) -> Result<Url, &'static str> {
    let url = Url::parse(raw.trim()).map_err(|_| "LINK")?;
    if matches!(url.scheme(), "http" | "https") && url.has_host() { Ok(url) } else { Err("LINK") }
}

/// Where the webview goes, in the window's logical pixels (the screen's CSS pixels).
#[derive(Deserialize, Clone, Copy)]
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
}

/// What a page reports to the screen: the address it moved to, or its new title.
#[derive(Serialize, Clone)]
struct Moved {
    id: String,
    url: Option<String>,
    title: Option<String>,
}

fn report(app: &tauri::AppHandle, id: &str, url: Option<String>, title: Option<String>) {
    let _ = app.emit_to("main", "web-moved", Moved { id: id.to_owned(), url, title });
}

fn find(app: &tauri::AppHandle, id: &str) -> Result<Webview, &'static str> {
    app.get_webview(&label(id)?).ok_or("GONE")
}

/// Shows web tab `id` at `bounds` on `url`, making its webview the first time.
#[tauri::command]
pub async fn web_open(app: tauri::AppHandle, id: String, url: String, bounds: Bounds) -> Result<(), &'static str> {
    let url = web_url(&url)?;
    if let Ok(webview) = find(&app, &id) {
        webview.set_bounds(bounds.rect()).map_err(|_| "WEBVIEW")?;
        webview.show().map_err(|_| "WEBVIEW")?;
        return webview.navigate(url).map_err(|_| "WEBVIEW");
    }
    let window = app.get_window("main").ok_or("WEBVIEW")?;
    let (moved, titled, opened) = (app.clone(), app.clone(), app.clone());
    let (moved_id, titled_id, opened_id) = (id.clone(), id.clone(), id.clone());
    let builder = WebviewBuilder::new(label(&id)?, WebviewUrl::External(url))
        // The page goes anywhere on the web; anything else (files, custom schemes) stays put.
        .on_navigation(|to| matches!(to.scheme(), "http" | "https"))
        // WebKit also checks subframe requests. Only the main document owns the tab address.
        .on_page_load(move |_, page| {
            if matches!(page.event(), tauri::webview::PageLoadEvent::Started)
                && matches!(page.url().scheme(), "http" | "https")
            {
                report(&moved, &moved_id, Some(page.url().to_string()), None);
            }
        })
        .on_document_title_changed(move |_, title| report(&titled, &titled_id, None, Some(title)))
        // A page's new window opens in the same tab.
        .on_new_window(move |to, _| {
            if let Ok(webview) = find(&opened, &opened_id) {
                let _ = webview.navigate(to);
            }
            tauri::webview::NewWindowResponse::Deny
        });
    let Rect { position, size } = bounds.rect();
    let webview = window.add_child(builder, position, size).map_err(|_| "WEBVIEW")?;
    report_focus(&webview, app, id);
    Ok(())
}

/// Tells the screen each time the user goes into the page: focus in a webview of its own is no event
/// in the main one.
#[cfg(windows)]
fn report_focus(webview: &Webview, app: tauri::AppHandle, id: String) {
    let _ = webview.with_webview(move |platform| {
        let heard = webview2_com::FocusChangedEventHandler::create(Box::new(move |_, _| {
            let _ = app.emit_to("main", "web-focused", &id);
            Ok(())
        }));
        let mut token = 0;
        // SAFETY: called on the webview's own thread with its live controller, which keeps the handler.
        let _ = unsafe { platform.controller().add_GotFocus(&heard, &mut token) };
    });
}
#[cfg(not(windows))]
fn report_focus(_: &Webview, _: tauri::AppHandle, _: String) {}

/// Moves web tab `id` (the pane was resized or scrolled into a new place).
#[tauri::command]
pub async fn web_bounds(app: tauri::AppHandle, id: String, bounds: Bounds) -> Result<(), &'static str> {
    find(&app, &id)?.set_bounds(bounds.rect()).map_err(|_| "WEBVIEW")
}

/// Hides web tab `id` (another tab or a menu is over its place) or shows it again; it keeps its page.
#[tauri::command]
pub async fn web_show(app: tauri::AppHandle, id: String, visible: bool) -> Result<(), &'static str> {
    let webview = find(&app, &id)?;
    if visible { webview.show() } else { webview.hide() }.map_err(|_| "WEBVIEW")
}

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
    let webview = find(&app, &id)?;
    match step {
        Step::Back => webview.eval("history.back()"),
        Step::Forward => webview.eval("history.forward()"),
        Step::Reload => webview.reload(),
    }
    .map_err(|_| "WEBVIEW")
}

/// Web tab `id` was closed: its webview and page go.
#[tauri::command]
pub async fn web_close(app: tauri::AppHandle, id: String) -> Result<(), &'static str> {
    match find(&app, &id) {
        Ok(webview) => webview.close().map_err(|_| "WEBVIEW"),
        Err(_) => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_and_addresses() {
        assert_eq!(label("t1-3").unwrap(), "web-t1-3");
        assert!(label("../x").is_err());
        assert!(label("").is_err());
        assert!(web_url("https://example.com/a?b").is_ok());
        assert!(web_url("file:///C:/x").is_err());
        assert!(web_url("javascript:alert(1)").is_err());
        assert!(web_url("http://").is_err());
    }
}
