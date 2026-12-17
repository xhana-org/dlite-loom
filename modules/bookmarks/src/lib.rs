//! The preview pane's bookmarks: web addresses and local paths, each list kept apart and in the
//! order they were added.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Bookmarks each list keeps; the oldest beyond this are dropped.
pub const MAX_BOOKMARKS: usize = 200;
const MAX_TITLE: usize = 120;
const MAX_ADDRESS: usize = 2048;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Bookmark {
    pub title: String,
    pub address: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Bookmarks {
    /// `http(s)://` addresses.
    #[serde(default)]
    pub web: Vec<Bookmark>,
    /// File and folder paths on the desktop.
    #[serde(default)]
    pub local: Vec<Bookmark>,
}

fn clip(text: &str, max: usize) -> String {
    text.trim().chars().take(max).collect()
}

fn is_web(address: &str) -> bool {
    let lower = address.to_ascii_lowercase();
    lower.starts_with("https://") || lower.starts_with("http://")
}

/// One list as kept: trimmed, non-empty, unique by address (first wins), each in its own kind, at
/// most `MAX_BOOKMARKS` (the newest). A missing title is the address.
fn tidy(list: Vec<Bookmark>, web: bool) -> Vec<Bookmark> {
    let mut seen = HashSet::new();
    let mut kept: Vec<Bookmark> = list
        .into_iter()
        .filter_map(|mark| {
            let address = mark.address.trim();
            if address.is_empty() || address.chars().count() > MAX_ADDRESS || is_web(address) != web {
                return None;
            }
            if !seen.insert(address.to_owned()) {
                return None;
            }
            let title = clip(&mark.title, MAX_TITLE);
            Some(Bookmark { title: if title.is_empty() { clip(address, MAX_TITLE) } else { title }, address: address.to_owned() })
        })
        .collect();
    if kept.len() > MAX_BOOKMARKS {
        kept.drain(..kept.len() - MAX_BOOKMARKS);
    }
    kept
}

impl Bookmarks {
    /// What is saved and served: both lists tidied. A web address in the local list (or the other
    /// way round) is dropped.
    pub fn normalized(self) -> Self {
        Self { web: tidy(self.web, true), local: tidy(self.local, false) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mark(title: &str, address: &str) -> Bookmark {
        Bookmark { title: title.into(), address: address.into() }
    }

    #[test]
    fn tidies_each_list() {
        let marks = Bookmarks {
            web: vec![mark("", " https://a.dev "), mark("dup", "https://a.dev"), mark("x", "C:\\x"), mark("b", "HTTP://b.dev")],
            local: vec![mark("src", "E:\\p\\src"), mark("web", "https://c.dev"), mark("  ", "/home/u")],
        }
        .normalized();
        assert_eq!(marks.web, vec![mark("https://a.dev", "https://a.dev"), mark("b", "HTTP://b.dev")]);
        assert_eq!(marks.local, vec![mark("src", "E:\\p\\src"), mark("/home/u", "/home/u")]);
    }

    #[test]
    fn keeps_the_newest() {
        let local = (0..MAX_BOOKMARKS + 5).map(|i| mark("", &format!("/p/{i}"))).collect();
        let marks = Bookmarks { web: vec![], local }.normalized();
        assert_eq!(marks.local.len(), MAX_BOOKMARKS);
        assert_eq!(marks.local[0].address, "/p/5");
    }

    #[test]
    fn reads_missing_lists() {
        let marks: Bookmarks = serde_json::from_str("{}").unwrap();
        assert_eq!(marks, Bookmarks::default());
    }
}
