use super::*;
use std::sync::Arc;

#[derive(Clone, Default)]
struct Kept(Arc<Mutex<Vec<(ReportKind, String, Option<String>, Vec<(String, usize)>)>>>);

impl ReportRelay for Kept {
    fn send(&self, report: Report<'_>) -> impl Future<Output = ReportSent> + Send {
        let images = report.images.iter().map(|i| (i.name.to_owned(), i.bytes.len())).collect();
        self.0.lock().unwrap().push((report.kind, report.text.to_owned(), report.device.map(str::to_owned), images));
        async { ReportSent::Delivered }
    }
}

fn draft(text: &str) -> Draft {
    Draft { kind: ReportKind::Bug, text: text.into(), version: "1.2.3".into(), device: None, images: vec![] }
}

fn image(bytes: &[u8]) -> DraftImage {
    DraftImage { name: "C:\\shots\\a.png".into(), mime: "image/png".into(), data: B64.encode(bytes) }
}

#[tokio::test]
async fn sends_trimmed_words_and_pictures_by_their_bare_names() {
    let kept = Kept::default();
    let reports = Reports::new(kept.clone());
    let mut d = draft("  broken  ");
    d.images.push(image(b"png"));
    reports.send(d, 0).await.unwrap();
    let sent = kept.0.lock().unwrap();
    assert_eq!(sent[0].1, "broken");
    assert_eq!(sent[0].2, None);
    assert_eq!(sent[0].3, vec![("a.png".to_owned(), 3)]);
}

#[tokio::test]
async fn device_lines_carry_this_computer_and_the_screen() {
    let kept = Kept::default();
    let reports = Reports::new(kept.clone());
    let mut d = draft("x");
    d.device = Some(Device { app: "pwa".into(), reach: "easy".into(), client: "UA\nfake".into(), screen: "390x844".into(), language: "ko".into() });
    reports.send(d, 0).await.unwrap();
    let lines = kept.0.lock().unwrap()[0].2.clone().unwrap();
    assert!(lines.starts_with(&format!("host: {} ", std::env::consts::OS)));
    assert!(lines.contains("app: pwa · easy\nclient: UAfake\n"));
}

#[tokio::test]
async fn refuses_what_is_empty_long_many_large_or_not_a_picture() {
    let reports = Reports::new(Kept::default());
    assert_eq!(reports.send(draft("   "), 0).await, Err("REPORT_EMPTY"));
    assert_eq!(reports.send(draft(&"a".repeat(MAX_TEXT + 1)), 0).await, Err("REPORT_TOO_LONG"));
    let mut many = draft("x");
    many.images = (0..=MAX_IMAGES).map(|_| image(b"p")).collect();
    assert_eq!(reports.send(many, 0).await, Err("REPORT_TOO_MANY"));
    let mut large = draft("x");
    large.images = vec![image(&vec![0; MAX_IMAGE_BYTES / 2 + 1]), image(&vec![0; MAX_IMAGE_BYTES / 2])];
    assert_eq!(reports.send(large, 0).await, Err("REPORT_TOO_LARGE"));
    let mut odd = draft("x");
    odd.images = vec![DraftImage { mime: "text/html".into(), ..image(b"p") }];
    assert_eq!(reports.send(odd, 0).await, Err("REPORT_IMAGE"));
}

#[tokio::test]
async fn waits_between_reports() {
    let reports = Reports::new(Kept::default());
    reports.send(draft("a"), 1_000).await.unwrap();
    assert_eq!(reports.send(draft("b"), 1_000 + GAP_MS - 1).await, Err("REPORT_BUSY"));
    reports.send(draft("c"), 1_000 + GAP_MS).await.unwrap();
}
