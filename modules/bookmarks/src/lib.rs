//! The preview home screen's launcher items, grid settings, and background image.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Maximum launcher items kept; the oldest beyond this are dropped.
pub const MAX_BOOKMARKS: usize = 200;
pub const DEFAULT_GRID_COLS: u8 = 4;
pub const MIN_GRID_COLS: u8 = 3;
pub const MAX_GRID_COLS: u8 = 6;
/// Built-in address for the session's default file browser app.
pub const DEFAULT_FILES_ADDRESS: &str = "files";

const MAX_TITLE: usize = 120;
const MAX_ADDRESS: usize = 2048;

fn default_grid_cols() -> u8 {
    DEFAULT_GRID_COLS
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Bookmark {
    #[serde(default)]
    pub title: String,
    pub address: String,
    #[serde(default)]
    pub col: u16,
    #[serde(default)]
    pub row: u16,
}

#[derive(Deserialize, Clone, Debug, PartialEq, Default)]
struct LegacyBookmark {
    #[serde(default)]
    title: String,
    address: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Bookmarks {
    /// Launcher app items with free grid coordinates `(col, row)`.
    #[serde(default)]
    pub items: Vec<Bookmark>,
    /// Grid column count (`MIN_GRID_COLS..=MAX_GRID_COLS`).
    #[serde(default = "default_grid_cols")]
    pub grid_cols: u8,
    /// Optional host file path for the home screen background image.
    #[serde(default)]
    pub background: Option<String>,
    /// True once default seeding / legacy migration has run.
    #[serde(default)]
    pub initialized: bool,
    /// Legacy web bookmarks, accepted on load for one-way migration.
    #[serde(default, skip_serializing)]
    web: Vec<LegacyBookmark>,
    /// Legacy local bookmarks, accepted on load for one-way migration.
    #[serde(default, skip_serializing)]
    local: Vec<LegacyBookmark>,
}

impl Default for Bookmarks {
    fn default() -> Self {
        Self {
            items: Vec::new(),
            grid_cols: DEFAULT_GRID_COLS,
            background: None,
            initialized: false,
            web: Vec::new(),
            local: Vec::new(),
        }
    }
}

fn clip(text: &str, max: usize) -> String {
    text.trim().chars().take(max).collect()
}

fn next_free(occupied: &HashSet<(u16, u16)>, cols: u16) -> (u16, u16) {
    for row in 0..u16::MAX {
        for col in 0..cols {
            if !occupied.contains(&(col, row)) {
                return (col, row);
            }
        }
    }
    (0, 0)
}

impl Bookmarks {
    /// What is saved and served: normalized grid settings, trimmed background path,
    /// migrated legacy bookmarks, deduplicated items, and collision-free cell coordinates.
    pub fn normalized(self) -> Self {
        let grid_cols = if self.grid_cols == 0 {
            DEFAULT_GRID_COLS
        } else {
            self.grid_cols.clamp(MIN_GRID_COLS, MAX_GRID_COLS)
        };
        let cols = u16::from(grid_cols);

        let background = self.background.and_then(|raw| {
            let trimmed = raw.trim();
            if trimmed.is_empty() || trimmed.chars().count() > MAX_ADDRESS {
                None
            } else {
                Some(trimmed.to_owned())
            }
        });

        let mut raw_items: Vec<(Bookmark, bool)> = Vec::new();
        if !self.initialized {
            raw_items.push((
                Bookmark {
                    title: DEFAULT_FILES_ADDRESS.to_owned(),
                    address: DEFAULT_FILES_ADDRESS.to_owned(),
                    col: 0,
                    row: 0,
                },
                false,
            ));
        }
        for item in self.items {
            raw_items.push((item, true));
        }
        if !self.initialized {
            for legacy in self.web.into_iter().chain(self.local) {
                raw_items.push((
                    Bookmark {
                        title: legacy.title,
                        address: legacy.address,
                        col: 0,
                        row: 0,
                    },
                    false,
                ));
            }
        }

        let mut seen = HashSet::new();
        let mut deduped: Vec<(Bookmark, bool)> = raw_items
            .into_iter()
            .filter_map(|(mark, has_pos)| {
                let address = mark.address.trim();
                if address.is_empty() || address.chars().count() > MAX_ADDRESS {
                    return None;
                }
                if !seen.insert(address.to_owned()) {
                    return None;
                }
                let title = clip(&mark.title, MAX_TITLE);
                Some((
                    Bookmark {
                        title: if title.is_empty() { clip(address, MAX_TITLE) } else { title },
                        address: address.to_owned(),
                        col: mark.col,
                        row: mark.row,
                    },
                    has_pos,
                ))
            })
            .collect();

        if deduped.len() > MAX_BOOKMARKS {
            deduped.drain(..deduped.len() - MAX_BOOKMARKS);
        }

        let mut occupied = HashSet::new();
        let mut items = Vec::with_capacity(deduped.len());
        for (mut mark, has_pos) in deduped {
            let desired = (mark.col.min(cols - 1), mark.row);
            let (col, row) = if has_pos && !occupied.contains(&desired) {
                desired
            } else {
                next_free(&occupied, cols)
            };
            occupied.insert((col, row));
            mark.col = col;
            mark.row = row;
            items.push(mark);
        }

        Self {
            items,
            grid_cols,
            background,
            initialized: true,
            web: Vec::new(),
            local: Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(title: &str, address: &str, col: u16, row: u16) -> Bookmark {
        Bookmark { title: title.into(), address: address.into(), col, row }
    }

    #[test]
    fn seeds_default_files_app_when_uninitialized() {
        let marks: Bookmarks = serde_json::from_str("{}").unwrap();
        let norm = marks.normalized();
        assert!(norm.initialized);
        assert_eq!(norm.grid_cols, DEFAULT_GRID_COLS);
        assert_eq!(norm.items, vec![item(DEFAULT_FILES_ADDRESS, DEFAULT_FILES_ADDRESS, 0, 0)]);
    }

    #[test]
    fn keeps_empty_list_once_initialized() {
        let marks = Bookmarks { items: vec![], initialized: true, ..Bookmarks::default() }.normalized();
        assert!(marks.initialized);
        assert!(marks.items.is_empty());
    }

    #[test]
    fn migrates_legacy_web_and_local_lists() {
        let raw = r#"{
            "web": [
                {"title": "", "address": " https://a.dev "},
                {"title": "dup", "address": "https://a.dev"}
            ],
            "local": [
                {"title": "src", "address": "E:\\p\\src"},
                {"title": " ", "address": "/home/u"}
            ]
        }"#;
        let marks: Bookmarks = serde_json::from_str(raw).unwrap();
        let norm = marks.normalized();
        assert_eq!(
            norm.items,
            vec![
                item("files", "files", 0, 0),
                item("https://a.dev", "https://a.dev", 1, 0),
                item("src", "E:\\p\\src", 2, 0),
                item("/home/u", "/home/u", 3, 0),
            ]
        );
        // Legacy fields are not serialized back out.
        let json = serde_json::to_string(&norm).unwrap();
        assert!(!json.contains("\"web\""));
        assert!(!json.contains("\"local\""));
    }

    #[test]
    fn clamps_cols_and_resolves_collisions() {
        let marks = Bookmarks {
            items: vec![
                item("a", "https://a.dev", 5, 0),
                item("b", "https://b.dev", 4, 0),
                item("c", "https://c.dev", 0, 0),
            ],
            grid_cols: 3,
            background: Some("  E:\\bg.png  ".into()),
            initialized: true,
            ..Bookmarks::default()
        }
        .normalized();
        assert_eq!(marks.grid_cols, 3);
        assert_eq!(marks.background.as_deref(), Some("E:\\bg.png"));
        // a clamps to (2,0); b wants (2,0) which is taken so it gets (0,0); c wants (0,0) so it gets (1,0).
        assert_eq!(marks.items[0].col, 2);
        assert_eq!(marks.items[0].row, 0);
        assert_eq!(marks.items[1].col, 0);
        assert_eq!(marks.items[1].row, 0);
        assert_eq!(marks.items[2].col, 1);
        assert_eq!(marks.items[2].row, 0);
    }

    #[test]
    fn keeps_the_newest() {
        let items = (0..MAX_BOOKMARKS + 5).map(|i| item("", &format!("/p/{i}"), 0, i as u16)).collect();
        let marks = Bookmarks { items, initialized: true, ..Bookmarks::default() }.normalized();
        assert_eq!(marks.items.len(), MAX_BOOKMARKS);
        assert_eq!(marks.items[0].address, "/p/5");
    }
}
