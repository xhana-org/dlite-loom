//! Clears what the webviews only keep to load pages faster. Each system's webview is asked for its
//! cache alone, while it runs: sign-ins to sites, pages' storage and the app's own data stay.

use tauri::webview::PlatformWebview;
use tauri::{AppHandle, Manager};

/// Called once the webview is done, with whether it cleared.
type Done = tauri::async_runtime::Sender<bool>;

/// The web tabs share the main webview's cache, so clearing through it covers them.
#[tauri::command]
pub async fn clear_web_cache(app: AppHandle) -> Result<(), &'static str> {
    let main = app.get_webview("main").ok_or("WINDOW")?;
    let (done, mut answer) = tauri::async_runtime::channel(1);
    main.with_webview(move |webview| clear(webview, done)).map_err(|_| "WEBVIEW")?;
    // No answer: the request itself failed and dropped `done`.
    if answer.recv().await == Some(true) { Ok(()) } else { Err("WEBVIEW") }
}

#[cfg(windows)]
fn clear(webview: PlatformWebview, done: Done) {
    use webview2_com::{ClearBrowsingDataCompletedHandler, Microsoft::Web::WebView2::Win32::*};
    use windows_core::Interface;
    let heard = ClearBrowsingDataCompletedHandler::create(Box::new(move |result| {
        let _ = done.try_send(result.is_ok());
        Ok(())
    }));
    // SAFETY: called on the webview's own thread with its live controller.
    let _ = unsafe {
        webview.controller().CoreWebView2()
            .and_then(|core| core.cast::<ICoreWebView2_13>()?.Profile())
            .and_then(|profile| profile.cast::<ICoreWebView2Profile2>()?.ClearBrowsingData(COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE, &heard))
    };
}

#[cfg(target_os = "macos")]
fn clear(webview: PlatformWebview, done: Done) {
    use objc2_foundation::{NSDate, NSSet};
    use objc2_web_kit::{WKWebView, WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeMemoryCache};
    // SAFETY: called on the main thread; the pointer is the live WKWebView tauri hands out.
    unsafe {
        let webview: &WKWebView = &*webview.inner().cast();
        let kinds = NSSet::from_slice(&[WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeMemoryCache]);
        let heard = block2::RcBlock::new(move || { let _ = done.try_send(true); });
        webview.configuration().websiteDataStore()
            .removeDataOfTypes_modifiedSince_completionHandler(&kinds, &NSDate::dateWithTimeIntervalSince1970(0.0), &heard);
    }
}

#[cfg(target_os = "linux")]
fn clear(webview: PlatformWebview, done: Done) {
    use webkit2gtk::{WebContextExt, WebViewExt, WebsiteDataManagerExtManual, WebsiteDataTypes, gio::Cancellable, glib::TimeSpan};
    let Some(data) = webview.inner().context().and_then(|context| context.website_data_manager()) else { return };
    // A time span of zero is all of it, whenever it was kept.
    data.clear(WebsiteDataTypes::DISK_CACHE | WebsiteDataTypes::MEMORY_CACHE, TimeSpan::from_seconds(0), None::<&Cancellable>,
        move |result| { let _ = done.try_send(result.is_ok()); });
}
