//! The preview home screen's launcher items, grid settings, and background image.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Maximum launcher items kept; the oldest beyond this are dropped.
pub const MAX_BOOKMARKS: usize = 200;
pub const DEFAULT_GRID_COLS: u8 = 4;
pub const MIN_GRID_COLS: u8 = 3;
pub const MAX_GRID_COLS: u8 = 6;
/// Built-in address for the session's default file explorer app.
pub const DEFAULT_FILES_ADDRESS: &str = "files";
/// Built-in apps that are always present on the preview home screen and cannot be removed.
pub const DEFAULT_BUILTIN_ADDRESSES: &[&str] = &[DEFAULT_FILES_ADDRESS, "diff", "plugin/"];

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
    /// `None` on load means an uninitialized/legacy file that should be seeded and migrated once.
    #[serde(default)]
    pub items: Option<Vec<Bookmark>>,
    /// Grid column count (`MIN_GRID_COLS..=MAX_GRID_COLS`).
    #[serde(default = "default_grid_cols")]
    pub grid_cols: u8,
    /// Optional host file path for the home screen background image.
    #[serde(default)]
    pub background: Option<String>,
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
            items: None,
            grid_cols: DEFAULT_GRID_COLS,
            background: None,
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

        let raw_items: Vec<(Bookmark, bool)> = match self.items {
            Some(existing) => existing.into_iter().map(|item| (item, true)).collect(),
            None => {
                let mut seeded: Vec<(Bookmark, bool)> = DEFAULT_BUILTIN_ADDRESSES
                    .iter()
                    .map(|&addr| {
                        (
                            Bookmark {
                                title: addr.to_owned(),
                                address: addr.to_owned(),
                                col: 0,
                                row: 0,
                            },
                            false,
                        )
                    })
                    .collect();
                for legacy in self.web.into_iter().chain(self.local) {
                    seeded.push((
                        Bookmark {
                            title: legacy.title,
                            address: legacy.address,
                            col: 0,
                            row: 0,
                        },
                        false,
                    ));
                }
                seeded
            }
        };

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

        // Ensure every built-in app is present (existing user positions and custom titles are preserved).
        for &addr in DEFAULT_BUILTIN_ADDRESSES {
            if seen.insert(addr.to_owned()) {
                deduped.push((
                    Bookmark {
                        title: addr.to_owned(),
                        address: addr.to_owned(),
                        col: 0,
                        row: 0,
                    },
                    false,
                ));
            }
        }

        if deduped.len() > MAX_BOOKMARKS {
            let excess = deduped.len() - MAX_BOOKMARKS;
            let mut dropped = 0usize;
            deduped.retain(|(mark, _)| {
                if dropped < excess && !DEFAULT_BUILTIN_ADDRESSES.contains(&mark.address.as_str()) {
                    dropped += 1;
                    false
                } else {
                    true
                }
            });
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
            items: Some(items),
            grid_cols,
            background,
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
    fn seeds_default_builtin_apps_when_items_missing() {
        let marks: Bookmarks = serde_json::from_str("{}").unwrap();
        let norm = marks.normalized();
        assert_eq!(norm.grid_cols, DEFAULT_GRID_COLS);
        assert_eq!(
            norm.items,
            Some(vec![
                item("files", "files", 0, 0),
                item("diff", "diff", 1, 0),
                item("plugin/", "plugin/", 2, 0),
            ])
        );
    }

    #[test]
    fn restores_builtin_apps_when_items_empty() {
        let marks: Bookmarks = serde_json::from_str(r#"{"items":[]}"#).unwrap();
        let norm = marks.normalized();
        assert_eq!(
            norm.items,
            Some(vec![
                item("files", "files", 0, 0),
                item("diff", "diff", 1, 0),
                item("plugin/", "plugin/", 2, 0),
            ])
        );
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
            Some(vec![
                item("files", "files", 0, 0),
                item("diff", "diff", 1, 0),
                item("plugin/", "plugin/", 2, 0),
                item("https://a.dev", "https://a.dev", 3, 0),
                item("src", "E:\\p\\src", 0, 1),
                item("/home/u", "/home/u", 1, 1),
            ])
        );
        let json = serde_json::to_string(&norm).unwrap();
        assert!(!json.contains("\"web\""));
        assert!(!json.contains("\"local\""));
    }

    #[test]
    fn clamps_cols_and_resolves_collisions() {
        let marks = Bookmarks {
            items: Some(vec![
                item("a", "https://a.dev", 5, 0),
                item("b", "https://b.dev", 4, 0),
                item("c", "https://c.dev", 0, 0),
            ]),
            grid_cols: 3,
            background: Some("  E:\\bg.png  ".into()),
            ..Bookmarks::default()
        }
        .normalized();
        assert_eq!(marks.grid_cols, 3);
        assert_eq!(marks.background.as_deref(), Some("E:\\bg.png"));
        let items = marks.items.unwrap();
        assert_eq!((items[0].col, items[0].row), (2, 0));
        assert_eq!((items[1].col, items[1].row), (0, 0));
        assert_eq!((items[2].col, items[2].row), (1, 0));
        assert_eq!(items.len(), 6);
    }

    #[test]
    fn keeps_the_newest_and_preserves_builtins() {
        let items = (0..MAX_BOOKMARKS + 5).map(|i| item("", &format!("/p/{i}"), 0, i as u16)).collect();
        let marks = Bookmarks { items: Some(items), ..Bookmarks::default() }.normalized();
        let kept = marks.items.unwrap();
        assert_eq!(kept.len(), MAX_BOOKMARKS);
        assert_eq!(kept[0].address, "/p/8");
        for &addr in DEFAULT_BUILTIN_ADDRESSES {
            assert!(kept.iter().any(|m| m.address == addr), "missing {addr}");
        }
    }
}
