//! Writing a text file the user edited. The screen's text has `\n` alone; the file keeps its own form.
use super::{Deserialize, PathBuf, Result, fs};
use crate::folders::local;
use std::hash::{DefaultHasher, Hasher};

/// The largest text file read and written.
pub(crate) const LIMIT: u64 = 2 * 1024 * 1024;

#[derive(Deserialize)]
pub struct WriteArgs {
    pub path: PathBuf,
    /// The file as last read or written ([`revision`]); `CHANGED` when it is another by now.
    pub revision: String,
    pub text: String,
}

#[derive(Deserialize)]
pub struct EditArgs {
    pub path: PathBuf,
    /// 1-based line `old` starts on.
    pub line: usize,
    /// The lines as the editor saw them, `\n` between; `CHANGED` when the file has others there by now.
    pub old: String,
    pub new: String,
}

/// Names the content of a text file. None when a text area would not give it back: it holds a lone `\r`.
pub(crate) fn revision(text: &str) -> Option<String> {
    if text.matches('\r').count() != text.matches("\r\n").count() { return None; }
    let mut hash = DefaultHasher::new();
    hash.write(text.as_bytes());
    Some(format!("{:x}", hash.finish()))
}

/// `text` as the file `old` would have it: its byte order mark and its line endings. Where those are mixed, the
/// lines before and after the edited ones keep theirs.
fn formed(old: &str, text: &str) -> String {
    let (mark, old) = old.strip_prefix('\u{feff}').map_or(("", old), |rest| ("\u{feff}", rest));
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let was: Vec<&str> = old.split_inclusive('\n').collect();
    let now: Vec<&str> = text.split_inclusive('\n').collect();
    let crlf = was.iter().filter(|l| l.ends_with("\r\n")).count();
    let usual = if crlf * 2 > old.matches('\n').count() { "\r\n" } else { "\n" };
    let same = |a: &&str, b: &&str| a.strip_suffix("\r\n").map_or(**a == **b, |body| b.strip_suffix('\n') == Some(body));
    let top = was.iter().zip(&now).take_while(|(a, b)| same(a, b)).count();
    let end = was[top..].iter().rev().zip(now[top..].iter().rev()).take_while(|(a, b)| same(a, b)).count();
    let mut out = String::with_capacity(old.len().max(text.len()) + now.len());
    out.push_str(mark);
    out.extend(was[..top].iter().copied());
    for line in &now[top..now.len() - end] {
        match line.strip_suffix('\n') {
            Some(body) => { out.push_str(body); out.push_str(usual); }
            None => out.push_str(line),
        }
    }
    out.extend(was[was.len() - end..].iter().copied());
    out
}

fn read(path: &std::path::Path) -> Result<String> {
    if !local(path) { return Err("PATH"); }
    let info = fs::metadata(path).map_err(|_| "path")?;
    if !info.is_file() || info.len() > LIMIT { return Err("large"); }
    fs::read_to_string(path).map_err(|_| "path")
}

/// Writes `text` in the form of `old`, the file as read; the file's new revision.
fn put(path: &std::path::Path, old: &str, text: &str) -> Result<String> {
    let next = formed(old, text);
    if next.len() as u64 > LIMIT { return Err("large"); }
    let made = revision(&next).ok_or("WRITE")?;
    if next != old { fs::write(path, next).map_err(|_| "WRITE")?; }
    Ok(made)
}

/// Writes the edited text; the file's new revision. A file that has the text already is as good as written: whoever
/// lost the answer to a save sends it again.
pub fn write_text(args: WriteArgs) -> Result<String> {
    let old = read(&args.path)?;
    let now = revision(&old).ok_or("CHANGED")?;
    if now != args.revision { return if formed(&old, &args.text) == old { Ok(now) } else { Err("CHANGED") }; }
    put(&args.path, &old, &args.text)
}

/// Puts `new` in place of the lines `old`, where they still are in the file.
pub fn edit_lines(args: EditArgs) -> Result<()> {
    let old = read(&args.path)?;
    revision(&old).ok_or("WRITE")?;
    let text = old.strip_prefix('\u{feff}').unwrap_or(&old).replace("\r\n", "\n");
    let mut lines: Vec<&str> = text.split('\n').collect();
    let was: Vec<&str> = args.old.split('\n').collect();
    let from = args.line.checked_sub(1).ok_or("CHANGED")?;
    if lines.get(from..from + was.len()) != Some(&was[..]) { return Err("CHANGED"); }
    let new = args.new.replace("\r\n", "\n");
    lines.splice(from..from + was.len(), new.split('\n'));
    put(&args.path, &old, &lines.join("\n")).map(drop)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_keeps_its_form_and_what_changed_since_it_was_read_is_not_written_over() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.txt");
        let write = |revision: &str, text: &str| write_text(WriteArgs { path: path.clone(), revision: revision.into(), text: text.into() });
        for (old, text, new) in [
            ("a\r\nb\r\n", "a\nx\ny\n", "a\r\nx\r\ny\r\n"),
            ("\u{feff}a\nb", "\u{feff}a\nb\n", "\u{feff}a\nb\n"),
            ("a\r\nb\nc\r\nd\r\n", "a\nb\nC\nnew\nd\n", "a\r\nb\nC\r\nnew\r\nd\r\n"),
            ("a\r\na\n", "a\na\na\n", "a\r\na\na\n"),
            ("한글\n", "", ""),
            ("", "🙂", "🙂"),
        ] {
            fs::write(&path, old).unwrap();
            let next = write(&revision(old).unwrap(), text).unwrap();
            assert_eq!(fs::read_to_string(&path).unwrap(), new);
            assert_eq!(next, revision(new).unwrap());
        }
        fs::write(&path, "agent\n").unwrap();
        assert_eq!(write(&revision("mine\n").unwrap(), "x"), Err("CHANGED"));
        assert_eq!(fs::read_to_string(&path).unwrap(), "agent\n");
        // The same save again, its answer lost the first time.
        fs::write(&path, "a\r\n").unwrap();
        let first = revision("a\r\n").unwrap();
        let saved = write(&first, "a\nb\n").unwrap();
        assert_eq!(write(&first, "a\nb\n"), Ok(saved));
        assert_eq!(write(&first, "a\nc\n"), Err("CHANGED"));
        assert_eq!(fs::read_to_string(&path).unwrap(), "a\r\nb\r\n");
        assert_eq!(revision("a\rb"), None);
    }

    #[test]
    fn lines_are_edited_only_where_they_still_are() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.txt");
        let edit = |line: usize, old: &str, new: &str| edit_lines(EditArgs { path: path.clone(), line, old: old.into(), new: new.into() });
        fs::write(&path, "\u{feff}a\r\nb\r\nc\r\n").unwrap();
        edit(2, "b", "B\nB2").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "\u{feff}a\r\nB\r\nB2\r\nc\r\n");
        assert_eq!(edit(2, "b", "x"), Err("CHANGED"));
        assert_eq!(edit(9, "c", "x"), Err("CHANGED"));
        edit(3, "B2\nc", "").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "\u{feff}a\r\nB\r\n\r\n");
    }
}
