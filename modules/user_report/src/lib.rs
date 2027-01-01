//! A user's bug report or idea: checked here, then carried by a [`ReportRelay`]. What the user
//! wrote and the pictures they pasted go as they are; where it was written goes only when they let
//! it, with this computer's system added to the screen's own account of itself.

use base64::{Engine, engine::general_purpose::STANDARD as B64};
use loom_contract::{Report, ReportImage, ReportKind, ReportRelay, ReportSent};
use serde::Deserialize;
use std::sync::Mutex;

/// Characters a report's words may have.
pub const MAX_TEXT: usize = 4000;
/// Pictures one report may carry.
pub const MAX_IMAGES: usize = 10;
/// Bytes all of one report's pictures may have together.
pub const MAX_IMAGE_BYTES: usize = 8 << 20;
/// Characters each line about the device may have.
const MAX_DEVICE_FIELD: usize = 300;
/// The shortest time between two reports from this computer, whoever sends them.
pub const GAP_MS: u64 = 10_000;
const MIMES: [&str; 4] = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/// A report as a screen sends it.
#[derive(Deserialize)]
pub struct Draft {
    pub kind: ReportKind,
    pub text: String,
    pub version: String,
    /// Absent when the user did not let it go.
    #[serde(default)]
    pub device: Option<Device>,
    #[serde(default)]
    pub images: Vec<DraftImage>,
}

/// Where the screen runs, as it tells it.
#[derive(Deserialize)]
pub struct Device {
    /// `desktop` (the desktop app's window), `pwa` (the installed app) or `browser`.
    pub app: String,
    /// How it reaches this desktop: `local`, `easy` or `private`.
    pub reach: String,
    /// The browser's own account of itself (its user agent).
    pub client: String,
    pub screen: String,
    pub language: String,
}

/// A pasted picture: its name, media type and bytes in standard base64.
#[derive(Deserialize)]
pub struct DraftImage {
    pub name: String,
    pub mime: String,
    pub data: String,
}

pub struct Reports<R> {
    relay: R,
    last_ms: Mutex<Option<u64>>,
}

impl<R: ReportRelay> Reports<R> {
    pub fn new(relay: R) -> Self {
        Self { relay, last_ms: Mutex::new(None) }
    }

    /// Checks `draft` and sends it. Codes: `REPORT_EMPTY` (no words and no pictures),
    /// `REPORT_TOO_LONG`, `REPORT_TOO_MANY`, `REPORT_TOO_LARGE`, `REPORT_IMAGE` (not a picture),
    /// `REPORT_BUSY` (one was just sent from here), `REPORT_LIMITED` (the receiver takes no more
    /// for now), `REPORT_REFUSED`, `REPORT_FAILED`.
    pub async fn send(&self, draft: Draft, now_ms: u64) -> Result<(), &'static str> {
        let text = draft.text.trim();
        if text.is_empty() && draft.images.is_empty() {
            return Err("REPORT_EMPTY");
        }
        if text.chars().count() > MAX_TEXT || draft.version.len() > 64 {
            return Err("REPORT_TOO_LONG");
        }
        if draft.images.len() > MAX_IMAGES {
            return Err("REPORT_TOO_MANY");
        }
        let mut bytes = Vec::with_capacity(draft.images.len());
        let mut total = 0;
        for image in &draft.images {
            if !MIMES.contains(&image.mime.as_str()) {
                return Err("REPORT_IMAGE");
            }
            let data = B64.decode(&image.data).map_err(|_| "REPORT_IMAGE")?;
            total += data.len();
            if total > MAX_IMAGE_BYTES {
                return Err("REPORT_TOO_LARGE");
            }
            bytes.push(data);
        }
        {
            let mut last = self.last_ms.lock().map_err(|_| "REPORT_FAILED")?;
            if last.is_some_and(|at| now_ms.saturating_sub(at) < GAP_MS) {
                return Err("REPORT_BUSY");
            }
            *last = Some(now_ms);
        }
        let images: Vec<ReportImage<'_>> = draft.images.iter().zip(&bytes)
            .map(|(image, bytes)| ReportImage { name: name_of(&image.name), mime: &image.mime, bytes })
            .collect();
        let device = draft.device.as_ref().map(device_lines);
        let report = Report { kind: draft.kind, text, version: &draft.version, device: device.as_deref(), images: &images };
        match self.relay.send(report).await {
            ReportSent::Delivered => Ok(()),
            ReportSent::Limited => Err("REPORT_LIMITED"),
            ReportSent::Refused => Err("REPORT_REFUSED"),
            ReportSent::Failed => Err("REPORT_FAILED"),
        }
    }
}

/// A file name without folders, at most 100 characters; `image` when nothing is left.
fn name_of(name: &str) -> &str {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("").trim();
    let end = base.char_indices().nth(100).map_or(base.len(), |(at, _)| at);
    if base.is_empty() { "image" } else { &base[..end] }
}

fn field(text: &str) -> String {
    text.chars().filter(|c| !c.is_control()).take(MAX_DEVICE_FIELD).collect()
}

/// The lines about where the report was written: this computer's system first, then the screen's.
fn device_lines(device: &Device) -> String {
    format!(
        "host: {} {}\napp: {} · {}\nclient: {}\nscreen: {}\nlanguage: {}",
        std::env::consts::OS,
        std::env::consts::ARCH,
        field(&device.app),
        field(&device.reach),
        field(&device.client),
        field(&device.screen),
        field(&device.language),
    )
}

#[cfg(test)]
mod tests;
