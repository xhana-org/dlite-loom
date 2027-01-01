//! Reports go to the official site's report endpoint, which hands them to the people who make the
//! app. One multipart POST: the words as `payload` (JSON), each picture as `image<N>`. No proxy, no
//! redirects, short timeouts.

use loom_contract::{Report, ReportKind, ReportRelay, ReportSent};
use reqwest::multipart::{Form, Part};
use std::time::Duration;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const TIMEOUT: Duration = Duration::from_secs(60);

/// Sends reports to `url`.
pub struct SiteRelay {
    url: String,
}

impl SiteRelay {
    pub fn new(url: String) -> Self {
        Self { url }
    }
}

impl ReportRelay for SiteRelay {
    fn send(&self, report: Report<'_>) -> impl Future<Output = ReportSent> + Send {
        let form = form(&report);
        let url = self.url.clone();
        async move {
            let Some(form) = form else { return ReportSent::Refused };
            let client = reqwest::Client::builder()
                .no_proxy()
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(CONNECT_TIMEOUT)
                .timeout(TIMEOUT)
                .build();
            let Ok(client) = client else { return ReportSent::Failed };
            match client.post(url).multipart(form).send().await {
                Ok(response) => outcome(response.status().as_u16()),
                Err(_) => ReportSent::Failed,
            }
        }
    }
}

fn form(report: &Report<'_>) -> Option<Form> {
    let kind = match report.kind {
        ReportKind::Bug => "bug",
        ReportKind::Idea => "idea",
    };
    let payload = serde_json::json!({ "kind": kind, "text": report.text, "version": report.version, "device": report.device });
    let mut form = Form::new().text("payload", payload.to_string());
    for (at, image) in report.images.iter().enumerate() {
        let part = Part::bytes(image.bytes.to_vec()).file_name(image.name.to_owned()).mime_str(image.mime).ok()?;
        form = form.part(format!("image{at}"), part);
    }
    Some(form)
}

fn outcome(status: u16) -> ReportSent {
    match status {
        200..=299 => ReportSent::Delivered,
        429 => ReportSent::Limited,
        400..=499 => ReportSent::Refused,
        _ => ReportSent::Failed,
    }
}
