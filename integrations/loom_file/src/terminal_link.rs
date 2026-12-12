use regex::Regex;
use serde::Serialize;
use std::{
    io::Read,
    path::{Path, PathBuf},
    sync::LazyLock,
};
use url::Url;

#[derive(Serialize)]
pub struct SourcePreview {
    path: String,
    line: usize,
    column: Option<usize>,
    text: String,
}

static POSITION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?::(\d+)(?::(\d+))?|#L(\d+)(?:C(\d+))?(?:-L?\d+)?|\((\d+)(?:,(\d+))?\))$")
        .unwrap()
});

fn location(raw: &str) -> super::Result<(PathBuf, usize, Option<usize>)> {
    let mut raw = raw;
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
    let raw = raw.strip_prefix("vscode://file/").unwrap_or(raw);
    let path = if raw.starts_with("file://") {
        let mut url = Url::parse(raw).map_err(|_| "link")?;
        if let Some(host) = url.host_str() {
            if !std::env::var("COMPUTERNAME").is_ok_and(|local| host.eq_ignore_ascii_case(&local)) {
                return Err("link");
            }
            url.set_host(None).map_err(|_| "link")?;
        }
        url.to_file_path().map_err(|_| "link")?
    } else if let Some(relative) = raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
        std::env::home_dir().ok_or("path")?.join(relative)
    } else {
        let path = Path::new(raw);
        if path.is_absolute() {
            path.to_owned()
        } else {
            std::env::home_dir().ok_or("path")?.join(path)
        }
    };
    let name = path.to_string_lossy().replace('\\', "/");
    if name.starts_with("//")
        || name.contains('\0')
        || name.get(2..).is_some_and(|s| s.contains(':'))
    {
        return Err("link");
    }
    Ok((path, line, column))
}

pub fn terminal_link(raw: &str) -> super::Result<Option<SourcePreview>> {
    if raw.starts_with("https://") || raw.starts_with("http://") {
        let url = Url::parse(raw).map_err(|_| "link")?;
        if !url.has_host() || !url.username().is_empty() || url.password().is_some() {
            return Err("link");
        }
        browser(url.as_str())?;
        return Ok(None);
    }
    let (path, line, column) = location(raw)?;
    let info = path.metadata().map_err(|_| "path")?;
    if !info.is_file() {
        return Err("path");
    }
    const LIMIT: u64 = 2 * 1024 * 1024;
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
        path: path.to_string_lossy().into_owned(),
        line,
        column,
        text,
    }))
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
        assert!(location("file://remote.invalid/file.txt").is_err());
    }
}
