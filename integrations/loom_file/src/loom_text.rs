//! `.loom` text: YAML a person or an AI can edit by hand. Every one-line string is double-quoted and every
//! multi-line string is a literal block, so nothing written can change meaning when a value holds `#`, `:`
//! or a word YAML reads as a number or a boolean. The file holds no comments.

use serde::Serialize;
use serde_yaml_ng::{Mapping, Value};

/// The data as `.loom` text: `version` first, then the data's fields in the order they are declared.
pub(crate) fn write<T: Serialize>(version: u32, data: &T) -> Result<String, &'static str> {
    let Value::Mapping(fields) = serde_yaml_ng::to_value(data).map_err(|_| "FORMAT")? else { return Err("FORMAT") };
    let mut top = Mapping::new();
    top.insert("version".into(), version.into());
    top.extend(fields);
    let mut out = String::new();
    map(&mut out, &top, 0);
    Ok(out)
}

fn pad(out: &mut String, indent: usize) {
    out.extend(std::iter::repeat_n(' ', indent));
}

fn map(out: &mut String, m: &Mapping, indent: usize) {
    for (k, v) in m {
        pad(out, indent);
        field(out, k, v, indent);
    }
}

/// `key: value` from where the key starts; nested values sit two columns in, lists at the key's column.
fn field(out: &mut String, k: &Value, v: &Value, indent: usize) {
    match k {
        Value::String(k) => key(out, k),
        other => scalar_line(out, other),
    }
    out.push(':');
    match v {
        Value::Mapping(m) if !m.is_empty() => {
            out.push('\n');
            map(out, m, indent + 2);
        }
        Value::Sequence(a) if !a.is_empty() => {
            out.push('\n');
            list(out, a, indent);
        }
        _ => {
            out.push(' ');
            scalar(out, v, indent + 2);
        }
    }
}

fn list(out: &mut String, a: &[Value], indent: usize) {
    for v in a {
        pad(out, indent);
        out.push('-');
        match v {
            Value::Mapping(m) if !m.is_empty() => {
                out.push(' ');
                for (i, (k, v)) in m.iter().enumerate() {
                    if i > 0 {
                        pad(out, indent + 2);
                    }
                    field(out, k, v, indent + 2);
                }
            }
            Value::Sequence(a) if !a.is_empty() => {
                out.push('\n');
                list(out, a, indent + 2);
            }
            _ => {
                out.push(' ');
                scalar(out, v, indent + 2);
            }
        }
    }
}

/// A key bare when YAML can only read it as that word, else quoted.
fn key(out: &mut String, k: &str) {
    let bare = k.chars().next().is_some_and(|c| c.is_ascii_alphabetic())
        && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        && !matches!(k.to_ascii_lowercase().as_str(), "true" | "false" | "null" | "yes" | "no" | "on" | "off" | "y" | "n");
    if bare { out.push_str(k) } else { quoted(out, k) }
}

/// Characters YAML reads as line breaks though JSON does not escape them.
const BREAKS: [char; 3] = ['\u{85}', '\u{2028}', '\u{2029}'];

/// A JSON string is a YAML double-quoted scalar: the same escapes mean the same characters, once the
/// breaks YAML alone knows are escaped too.
fn quoted(out: &mut String, s: &str) {
    let json = serde_json::to_string(s).unwrap_or_default();
    for c in json.chars() {
        if BREAKS.contains(&c) { out.push_str(&format!("\\u{:04x}", c as u32)) } else { out.push(c) }
    }
}

fn scalar(out: &mut String, v: &Value, block: usize) {
    match v {
        Value::String(s) => match literal(s) {
            Some((chomp, body)) => {
                out.push('|');
                out.push_str(chomp);
                for line in body.split('\n') {
                    out.push('\n');
                    if !line.is_empty() {
                        pad(out, block);
                        out.push_str(line);
                    }
                }
            }
            None => quoted(out, s),
        },
        other => scalar_line(out, other),
    }
    out.push('\n');
}

/// A value that is no string: an empty mapping or list, a number, a boolean or null.
fn scalar_line(out: &mut String, v: &Value) {
    match v {
        Value::Mapping(_) => out.push_str("{}"),
        Value::Sequence(_) => out.push_str("[]"),
        // A whole number written as a float (a place) reads back the same without its `.0`.
        Value::Number(n) => match n.as_f64().filter(|f| n.is_f64() && f.fract() == 0.0 && f.abs() < 1e15) {
            Some(whole) => out.push_str(&(whole as i64).to_string()),
            None => out.push_str(&n.to_string()),
        },
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::String(s) => quoted(out, s),
        Value::Null | Value::Tagged(_) => out.push_str("null"),
    }
}

/// A multi-line string as a literal block: its chomping indicator and the lines to write. Text a block
/// cannot hold as is (control characters, a first line that starts with a blank) stays quoted.
fn literal(s: &str) -> Option<(&'static str, &str)> {
    let text = s.trim_end_matches('\n');
    let first = text.lines().find(|l| !l.is_empty())?;
    if !text.contains('\n') && text.len() == s.len()
        || first.starts_with([' ', '\t'])
        || s.chars().any(|c| c.is_control() && c != '\n' && c != '\t' || BREAKS.contains(&c))
    {
        return None;
    }
    Some(match s.len() - text.len() {
        0 => ("-", s),
        1 => ("", text),
        _ => ("+", &s[..s.len() - 1]),
    })
}

/// The line (from 1) of a plain one-line value holding ` #`, which YAML would cut there as a comment, or
/// of a comment line. A `.loom` file has no comments, so the read stops instead of losing the rest.
pub(crate) fn comment(text: &str) -> Option<usize> {
    // The column of the line that opened the literal or folded block being skipped.
    let mut block: Option<usize> = None;
    for (i, line) in text.lines().enumerate() {
        let indent = line.len() - line.trim_start_matches(' ').len();
        let mut value = line.trim_start();
        if let Some(open) = block {
            if value.is_empty() || indent > open {
                continue;
            }
            block = None;
        }
        let mut column = indent;
        while let Some(rest) = value.strip_prefix("- ") {
            value = rest.trim_start();
            column = line.len() - value.len();
        }
        let dashed = column > indent;
        if value.starts_with('#') {
            return Some(i + 1);
        }
        let keyed = match value.strip_prefix(['"', '\'']) {
            Some(rest) => {
                let end = closing(rest, value.as_bytes()[0]);
                let after = rest[end..].trim_start();
                match after.strip_prefix(':') {
                    Some(v) => Some(v),
                    None if after.starts_with('#') => return Some(i + 1),
                    None => continue,
                }
            }
            None => value.find([':']).filter(|&at| value[at + 1..].starts_with([' ', '\t'])).map(|at| &value[at + 1..])
                .or(value.strip_suffix(':').map(|_| "")),
        };
        let (value, opened) = match keyed {
            Some(v) => (v.trim_start(), column),
            None => (value, if dashed { indent } else { column }),
        };
        if value.starts_with(['|', '>']) {
            block = Some(opened);
        } else if value.starts_with('#') || !value.starts_with(['"', '\'']) && (value.contains(" #") || value.contains("\t#")) {
            return Some(i + 1);
        } else if let Some(rest) = value.strip_prefix(['"', '\'']) {
            let end = closing(rest, value.as_bytes()[0]);
            if rest[end..].trim_start().starts_with('#') {
                return Some(i + 1);
            }
        }
    }
    None
}

/// Where a quoted scalar that opened with `quote` ends in `rest`: just past its closing quote.
fn closing(rest: &str, quote: u8) -> usize {
    let bytes = rest.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' if quote == b'"' => i += 2,
            b'\'' if quote == b'\'' && bytes.get(i + 1) == Some(&b'\'') => i += 2,
            b if b == quote => return i + 1,
            _ => i += 1,
        }
    }
    bytes.len()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    #[test]
    fn every_string_reads_back_as_written() {
        let words = [
            "-worker", "a: b", "x #y", "C#", "#tag", "yes", "no", "true", "null", "~", "1.0", "21", "", " lead",
            "say \"hi\"", "it's", "back\\slash", "tab\there", "{x}", "[x]", "*star", "&anchor", "!tag", "%pct", "@at", "`tick`",
            "two\nlines", "ends\n", "two ends\n\n", "\nleading", "  indented\nnext", "x #y\n- z: w\n", "\n\n", "trailing \nspace ", "next\u{85}line", "line\u{2028}sep", "two\nnext\u{85}line",
        ];
        let data: BTreeMap<String, Vec<String>> =
            words.iter().map(|w| (w.to_string(), vec![w.to_string()])).collect();
        let text = write(1, &data).unwrap();
        assert_eq!(comment(&text), None, "{text}");
        assert!(text.starts_with("version: 1\n"), "{text}");
        let mut back: Mapping = serde_yaml_ng::from_str(&text).unwrap();
        back.remove("version");
        let back: BTreeMap<String, Vec<String>> = serde_yaml_ng::from_value(Value::Mapping(back)).unwrap();
        assert_eq!(back, data, "{text}");
        assert!(text.contains("\"x #y\""), "one-line words are quoted: {text}");
        assert!(text.contains("|-\n  two\n  lines"), "long words are literal blocks: {text}");
    }

    #[test]
    fn a_hand_written_comment_is_refused_where_it_stands() {
        assert_eq!(comment("name: \"Deploy #now\"\nbody: |\n  keep # this\n  - x #y\nid: a"), None);
        assert_eq!(comment("nodes:\n- id: a\n  name: Deploy #now\n"), Some(3));
        assert_eq!(comment("- text: |\n    text # fine\n  en: x #y\n"), Some(3));
        assert_eq!(comment("id: a\n# note\n"), Some(2));
        assert_eq!(comment("name: \"ok\" # note\n"), Some(1));
        assert_eq!(comment("- x #y\n"), Some(1));
        assert_eq!(comment("name: C#\nkey: a#b\n"), None);
        assert_eq!(comment("id: a\nname: #lost\n"), Some(2), "a value that starts as a comment would read as null");
        assert_eq!(comment("- en: #lost\n"), Some(1));
        assert_eq!(comment("name: a\t#lost\n"), Some(1), "a tab opens a comment as a space does");
        assert_eq!(comment("name:\ta #lost\n"), Some(1));
    }
}
