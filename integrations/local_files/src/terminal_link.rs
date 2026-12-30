use super::preview::{self, FormatStrategy, SpreadsheetData};
use base64::Engine;
use regex::Regex;
use serde::Serialize;
use std::{
    borrow::Cow,
    io::Read,
    path::{Path, PathBuf},
    sync::LazyLock,
};
use url::Url;

#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum PreviewKind {
    Text,
    Image,
    Dir,
    Model,
    Spreadsheet,
    Pdf,
}

#[derive(Serialize)]
pub struct SourcePreview {
    kind: PreviewKind,
    path: String,
    line: usize,
    column: Option<usize>,
    text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    mime: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sheet: Option<SpreadsheetData>,
    /// Names the text read, for writing an edit of it; absent when it can only be shown.
    #[serde(skip_serializing_if = "Option::is_none")]
    revision: Option<String>,
}

static POSITION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?::(\d+)(?::(\d+))?|#L(\d+)(?:C(\d+))?(?:-L?\d+)?|\((\d+)(?:,(\d+))?\))$")
        .unwrap()
});

fn is_windows_drive(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() >= 3
        && b[0].is_ascii_alphabetic()
        && b[1] == b':'
        && (b[2] == b'/' || b[2] == b'\\')
}

/// Strips accidental leading slashes before a Windows drive letter (e.g. `/E:/foo` or `///C:\bar`).
fn strip_leading_slash_before_drive(raw: &str) -> &str {
    if raw.starts_with('/') {
        let trimmed = raw.trim_start_matches('/');
        if is_windows_drive(trimmed) {
            return trimmed;
        }
    }
    raw
}

fn normalize_file_url(raw: &str) -> Cow<'_, str> {
    let Some(rest) = raw
        .strip_prefix("file://")
        .or_else(|| raw.strip_prefix("FILE://"))
    else {
        return Cow::Borrowed(raw);
    };
    let trimmed = rest.trim_start_matches('/');
    if is_windows_drive(trimmed) {
        return Cow::Owned(format!("file:///{}", trimmed.replace('\\', "/")));
    }
    Cow::Borrowed(raw)
}

fn percent_decode_utf8(input: &str) -> Option<String> {
    if !input.contains('%') {
        return None;
    }
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16)?;
            let lo = (bytes[i + 2] as char).to_digit(16)?;
            out.push(((hi << 4) | lo) as u8);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn resolve_path(raw: &str, base: Option<&Path>) -> super::Result<PathBuf> {
    let raw = raw
        .strip_prefix("vscode://file/")
        .or_else(|| raw.strip_prefix("VSCODE://file/"))
        .unwrap_or(raw);
    let path = if raw.starts_with("file://") || raw.starts_with("FILE://") {
        let normalized = normalize_file_url(raw);
        let mut url = Url::parse(&normalized).map_err(|_| "link")?;
        if let Some(host) = url.host_str() {
            if !host.eq_ignore_ascii_case("localhost")
                && !std::env::var("COMPUTERNAME")
                    .is_ok_and(|local| host.eq_ignore_ascii_case(&local))
            {
                return Err("link");
            }
            url.set_host(None).map_err(|_| "link")?;
        }
        url.to_file_path().map_err(|_| "link")?
    } else {
        let raw = strip_leading_slash_before_drive(raw);
        if let Some(relative) = raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
            std::env::home_dir().ok_or("path")?.join(relative)
        } else {
            let path = Path::new(raw);
            if path.is_absolute() {
                path.to_owned()
            } else if let Some(dir) = base {
                let candidate = dir.join(path);
                if candidate.exists() {
                    candidate
                } else if let Some(home) = std::env::home_dir() {
                    let fallback = home.join(path);
                    if fallback.exists() {
                        fallback
                    } else {
                        candidate
                    }
                } else {
                    candidate
                }
            } else {
                std::env::home_dir().ok_or("path")?.join(path)
            }
        }
    };
    let name = path.to_string_lossy().replace('\\', "/");
    if name.starts_with("//")
        || name.contains('\0')
        || name.get(2..).is_some_and(|s| s.contains(':'))
    {
        return Err("link");
    }
    Ok(path)
}

fn location(raw: &str, base: Option<&Path>) -> super::Result<(PathBuf, usize, Option<usize>)> {
    let mut raw = raw.trim();
    let mut line = 1;
    let mut column = None;
    if let Some(m) = POSITION.captures(raw) {
        let mut nums = m
            .iter()
            .skip(1)
            .flatten()
            .map(|n| n.as_str().parse::<usize>().unwrap_or(usize::MAX));
        line = nums.next().unwrap_or(1).max(1);
        column = nums.next().filter(|n| *n > 0);
        raw = &raw[..m.get(0).unwrap().start()];
    }
    let path = resolve_path(raw, base)?;
    if !path.exists() && !raw.starts_with("file://") && !raw.starts_with("FILE://") {
        if let Some(decoded) = percent_decode_utf8(raw) {
            if let Ok(alt) = resolve_path(&decoded, base) {
                if alt.exists() {
                    return Ok((alt, line, column));
                }
            }
        }
    }
    Ok((path, line, column))
}

pub fn terminal_link(raw: &str) -> super::Result<Option<SourcePreview>> {
    terminal_link_in(raw, None)
}

pub fn terminal_link_in(raw: &str, base: Option<&Path>) -> super::Result<Option<SourcePreview>> {
    let raw = raw.trim();
    if raw.starts_with("https://") || raw.starts_with("http://") {
        let url = Url::parse(raw).map_err(|_| "link")?;
        if !url.has_host() || !url.username().is_empty() || url.password().is_some() {
            return Err("link");
        }
        browser(url.as_str())?;
        return Ok(None);
    }
    let (path, line, column) = location(raw, base)?;
    let info = path.metadata().map_err(|_| "path")?;
    let display_path = path.to_string_lossy().into_owned();
    if info.is_dir() {
        return Ok(Some(SourcePreview {
            kind: PreviewKind::Dir,
            path: display_path,
            line: 1,
            column: None,
            text: String::new(),
            mime: None,
            sheet: None,
            revision: None,
        }));
    }
    if !info.is_file() {
        return Err("path");
    }
    let (strategy, ext) = preview::classify(&path);
    match strategy {
        FormatStrategy::ShmcMesh | FormatStrategy::ModelMesh => {
            const MODEL_LIMIT: u64 = 64 * 1024 * 1024;
            if info.len() > MODEL_LIMIT {
                return Err("large");
            }
            let meshbin = match strategy {
                FormatStrategy::ShmcMesh => {
                    let bytes = std::fs::read(&path).map_err(|_| "path")?;
                    preview::shmc::unpack_mesh(&bytes).ok_or("binary")?
                }
                _ => preview::model::load_mesh_bin(&path, &ext).map_err(|_| "binary")?,
            };
            Ok(Some(SourcePreview {
                kind: PreviewKind::Model,
                path: display_path,
                line: 1,
                column: None,
                text: base64::engine::general_purpose::STANDARD.encode(meshbin),
                mime: None,
                sheet: None,
                revision: None,
            }))
        }
        FormatStrategy::Spreadsheet => {
            const SHEET_LIMIT: u64 = 32 * 1024 * 1024;
            if info.len() > SHEET_LIMIT {
                return Err("large");
            }
            let sheet = preview::spreadsheet::preview_spreadsheet(&path).map_err(|_| "binary")?;
            Ok(Some(SourcePreview {
                kind: PreviewKind::Spreadsheet,
                path: display_path,
                line: 1,
                column: None,
                text: String::new(),
                mime: None,
                sheet: Some(sheet),
                revision: None,
            }))
        }
        FormatStrategy::Pdf => {
            const PDF_LIMIT: u64 = 16 * 1024 * 1024;
            if info.len() > PDF_LIMIT {
                return Err("large");
            }
            let bytes = std::fs::read(&path).map_err(|_| "path")?;
            if !bytes.starts_with(b"%PDF") {
                return Err("binary");
            }
            Ok(Some(SourcePreview {
                kind: PreviewKind::Pdf,
                path: display_path,
                line: 1,
                column: None,
                text: base64::engine::general_purpose::STANDARD.encode(bytes),
                mime: Some("application/pdf".to_owned()),
                sheet: None,
                revision: None,
            }))
        }
        FormatStrategy::Psd
        | FormatStrategy::Tiff
        | FormatStrategy::Eps
        | FormatStrategy::RawImage
        | FormatStrategy::SolidCad => {
            let (img_bytes, mime) = match strategy {
                FormatStrategy::Psd => (preview::psd::psd_to_png(&path, 1600).map_err(|_| "binary")?, "image/png"),
                FormatStrategy::Tiff => (preview::tiff_eps::tiff_to_png(&path, 1600).map_err(|_| "binary")?, "image/png"),
                FormatStrategy::Eps => (preview::tiff_eps::eps_to_png(&path).map_err(|_| "binary")?, "image/png"),
                FormatStrategy::RawImage => (preview::embedded::raw_embedded_jpeg(&path).map_err(|_| "binary")?, "image/jpeg"),
                FormatStrategy::SolidCad => preview::embedded::solid_embedded_preview(&path).map_err(|_| "binary")?,
                _ => unreachable!(),
            };
            Ok(Some(SourcePreview {
                kind: PreviewKind::Image,
                path: display_path,
                line: 1,
                column: None,
                text: base64::engine::general_purpose::STANDARD.encode(img_bytes),
                mime: Some(mime.to_owned()),
                sheet: None,
                revision: None,
            }))
        }
        FormatStrategy::NativeImage(mime) => {
            const IMAGE_LIMIT: u64 = 8 * 1024 * 1024;
            if info.len() > IMAGE_LIMIT {
                return Err("large");
            }
            let mut bytes = Vec::new();
            std::fs::File::open(&path)
                .map_err(|_| "path")?
                .take(IMAGE_LIMIT + 1)
                .read_to_end(&mut bytes)
                .map_err(|_| "path")?;
            if bytes.len() as u64 > IMAGE_LIMIT {
                return Err("large");
            }
            Ok(Some(SourcePreview {
                kind: PreviewKind::Image,
                path: display_path,
                line: 1,
                column: None,
                text: base64::engine::general_purpose::STANDARD.encode(bytes),
                mime: Some(mime.to_owned()),
                sheet: None,
                revision: None,
            }))
        }
        FormatStrategy::Text => {
            use crate::write::LIMIT;
            if info.len() > LIMIT {
                return Err("large");
            }
            let mut text = String::new();
            std::fs::File::open(&path)
                .map_err(|_| "path")?
                .take(LIMIT + 1)
                .read_to_string(&mut text)
                .map_err(|_| "binary")?;
            if text.len() as u64 > LIMIT {
                return Err("large");
            }
            if text.contains('\0') {
                return Err("binary");
            }
            Ok(Some(SourcePreview {
                kind: PreviewKind::Text,
                path: display_path,
                line,
                column,
                revision: crate::write::revision(&text),
                text,
                mime: None,
                sheet: None,
            }))
        }
    }
}

#[cfg(windows)]
fn browser(uri: &str) -> super::Result<()> {
    use std::ptr::null;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    let wide: Vec<_> = uri.encode_utf16().chain([0]).collect();
    // Both strings are NUL terminated and live through the synchronous call.
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            windows_sys::w!("open"),
            wide.as_ptr(),
            null(),
            null(),
            1,
        )
    };
    if result as isize <= 32 {
        Err("link")
    } else {
        Ok(())
    }
}

#[cfg(not(windows))]
fn browser(uri: &str) -> super::Result<()> {
    let app = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    let mut child = std::process::Command::new(app)
        .arg(uri)
        .spawn()
        .map_err(|_| "link")?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_only_text_and_resolves_positions() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("테스트 code.rs");
        std::fs::write(&path, "one\ntwo").unwrap();
        let url = Url::from_file_path(&path).unwrap();
        for raw in [
            format!("{url}#L2C3"),
            format!("{}:2:3", path.display()),
            format!("{}(2,3)", path.display()),
        ] {
            let view = terminal_link(&raw).unwrap().unwrap();
            assert_eq!(
                (view.line, view.column, view.text.as_str()),
                (2, Some(3), "one\ntwo")
            );
        }
        std::fs::write(&path, b"\x00").unwrap();
        assert!(matches!(terminal_link(url.as_str()), Err("binary")));
        assert!(location("file://remote.invalid/file.txt", None).is_err());
    }

    #[test]
    fn resolves_leading_slash_drive_and_relative_paths() {
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("src");
        std::fs::create_dir_all(&sub).unwrap();
        let path = sub.join("hello world.ts");
        std::fs::write(&path, "alpha\nbeta").unwrap();

        // Relative path resolved against workspace base directory.
        let rel = terminal_link_in("src/hello world.ts:2", Some(dir.path()))
            .unwrap()
            .unwrap();
        assert_eq!((rel.line, rel.text.as_str()), (2, "alpha\nbeta"));

        // Percent-encoded relative path (as produced by markdown-it href normalization).
        let encoded = terminal_link_in("src/hello%20world.ts", Some(dir.path()))
            .unwrap()
            .unwrap();
        assert_eq!(encoded.text.as_str(), "alpha\nbeta");

        // Windows drive path with accidental leading slash(es) or 2-slash file:// URI.
        if cfg!(windows) {
            let slash_path = path.to_string_lossy().replace('\\', "/");
            for raw in [
                format!("/{slash_path}:2"),
                format!("///{slash_path}#L2"),
                format!("file://{slash_path}"),
                format!("file:////{slash_path}"),
                format!("vscode://file//{slash_path}:2"),
            ] {
                let view = terminal_link(&raw).unwrap().unwrap();
                assert_eq!(view.text.as_str(), "alpha\nbeta", "failed for {raw}");
            }
        }
    }

    #[test]
    fn returns_dir_and_image_previews() {
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("folder");
        std::fs::create_dir_all(&sub).unwrap();
        let dir_view = terminal_link(sub.to_str().unwrap()).unwrap().unwrap();
        assert_eq!(dir_view.kind, PreviewKind::Dir);

        let img = dir.path().join("sample.png");
        std::fs::write(&img, [0x89, b'P', b'N', b'G']).unwrap();
        let img_view = terminal_link(img.to_str().unwrap()).unwrap().unwrap();
        assert_eq!(img_view.kind, PreviewKind::Image);
        assert_eq!(img_view.mime.as_deref(), Some("image/png"));
        assert!(!img_view.text.is_empty());
    }
}
