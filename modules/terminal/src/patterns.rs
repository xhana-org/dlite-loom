use regex::{Regex, RegexBuilder, RegexSet, RegexSetBuilder};
use std::collections::BTreeMap;
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

pub const DEFAULT_PATTERNS: &str = include_str!("../assets/terminal-patterns.json");

#[derive(Deserialize, Serialize)]
pub struct PatternData {
    version: u32,
    #[serde(default = "bundled_folds")]
    folds: FoldData,
    notices: Vec<String>,
    options: Vec<String>,
    navigation: Vec<String>,
    answers: Vec<String>,
    // Older saved files predate these lists; they fall back to the bundled marks.
    #[serde(default = "bundled_composer")]
    composer: Vec<String>,
    #[serde(default = "bundled_selection")]
    selection: Vec<String>,
    #[serde(default = "bundled_radio")]
    radio: Vec<String>,
}

#[derive(Deserialize, Serialize)]
struct FoldData {
    shortcut: String,
    branch: String,
    agents: BTreeMap<String, Vec<FoldRule<String>>>,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct FoldRule<T> {
    pub heading: T,
    pub body: T,
    pub end: T,
}

fn bundled_folds() -> FoldData {
    let file: serde_json::Value = serde_json::from_str(DEFAULT_PATTERNS).unwrap();
    serde_json::from_value(file["folds"].clone()).unwrap()
}

// One source for the defaults: the bundled file.
fn bundled_marks(field: &str) -> Vec<String> {
    let file: serde_json::Value = serde_json::from_str(DEFAULT_PATTERNS).unwrap();
    serde_json::from_value(file[field].clone()).unwrap()
}
fn bundled_composer() -> Vec<String> {
    bundled_marks("composer")
}
fn bundled_selection() -> Vec<String> {
    bundled_marks("selection")
}
fn bundled_radio() -> Vec<String> {
    bundled_marks("radio")
}

pub(crate) struct Patterns {
    pub shortcut: Regex,
    pub branch: Regex,
    pub folds: BTreeMap<String, Vec<FoldRule<Regex>>>,
    pub notices: RegexSet,
    pub options: RegexSet,
    pub navigation: RegexSet,
    pub answers: RegexSet,
    /// Glyphs an agent draws at the start of its input line (`❯ draft`).
    pub composer: Vec<String>,
    /// Extra glyphs a menu draws before its highlighted option.
    pub selection: Vec<String>,
    /// Glyphs a menu draws before every option.
    pub radio: Vec<String>,
}

impl Patterns {
    /// The text after a composer mark at the very start of `text`, if it has one.
    pub fn composer_tail<'a>(&self, text: &'a str) -> Option<&'a str> {
        self.composer.iter().find_map(|mark| text.strip_prefix(mark.as_str()))
    }
    pub fn is_composer(&self, text: &str) -> bool {
        self.composer_tail(text).is_some()
    }
    /// A selection glyph can also mark an input inside a bordered editor or a logged echo.
    pub fn input_tail<'a>(&self, text: &'a str) -> Option<&'a str> {
        self.composer_tail(text).or_else(|| self.selection.iter().find_map(|mark| {
            text.strip_prefix(mark.as_str()).filter(|tail| tail.is_empty() || tail.starts_with(char::is_whitespace))
        }))
    }
    /// Whether `text` starts with a mark a menu uses for its highlighted option.
    pub fn is_selected(&self, text: &str) -> bool {
        self.is_composer(text) || self.selection.iter().any(|m| text.starts_with(m.as_str()))
    }
    /// `text` without leading spaces, box edges, composer and selection marks.
    pub fn strip_marks<'a>(&self, mut text: &'a str) -> &'a str {
        loop {
            let next = text.trim_start_matches([' ', '│', '┃']);
            let next = self
                .composer
                .iter()
                .chain(&self.selection)
                .chain(&self.radio)
                .find_map(|mark| next.strip_prefix(mark.as_str()))
                .unwrap_or(next);
            if next.len() == text.len() {
                return text;
            }
            text = next;
        }
    }
}

impl PatternData {
    fn compile(self) -> Option<Patterns> {
        if self.version != 1 {
            return None;
        }
        fn set(items: Vec<String>) -> Option<RegexSet> {
            if items.len() > 128 || items.iter().any(|s| s.len() > 4096) {
                return None;
            }
            let set = RegexSetBuilder::new(items)
                .size_limit(2 * 1024 * 1024)
                .build()
                .ok()?;
            (!set.is_match("")).then_some(set)
        }
        fn marks(items: Vec<String>) -> Option<Vec<String>> {
            let valid = |m: &String| {
                !m.is_empty() && m.chars().count() <= 2 && !m.chars().any(char::is_whitespace)
            };
            (items.len() <= 16 && items.iter().all(valid)).then_some(items)
        }
        fn pattern(source: &str) -> Option<Regex> {
            if source.len() > 4096 { return None; }
            let re = RegexBuilder::new(source).size_limit(256 * 1024).build().ok()?;
            (!re.is_match("")).then_some(re)
        }
        let mut folds = BTreeMap::new();
        for (key, rules) in self.folds.agents {
            loom_contract::Agent::from_key(&key)?;
            if rules.len() > 16 { return None; }
            let mut compiled = Vec::new();
            for rule in rules {
                compiled.push(FoldRule {
                    heading: pattern(&rule.heading)?,
                    body: pattern(&rule.body)?,
                    end: pattern(&rule.end)?,
                });
            }
            folds.insert(key, compiled);
        }
        Some(Patterns {
            shortcut: pattern(&self.folds.shortcut)?,
            branch: pattern(&self.folds.branch)?,
            folds,
            notices: set(self.notices)?,
            options: set(self.options)?,
            navigation: set(self.navigation)?,
            answers: set(self.answers)?,
            composer: marks(self.composer).filter(|m| !m.is_empty())?,
            selection: marks(self.selection)?,
            radio: marks(self.radio)?,
        })
    }
}

static ACTIVE: OnceLock<(Patterns, bool)> = OnceLock::new();
fn bundled() -> Patterns {
    serde_json::from_str::<PatternData>(DEFAULT_PATTERNS)
        .unwrap()
        .compile()
        .unwrap()
}

pub fn load_patterns(load: impl FnOnce() -> Result<PatternData, &'static str>) -> bool {
    ACTIVE
        .get_or_init(|| match load().ok().and_then(PatternData::compile) {
            Some(patterns) => (patterns, true),
            None => (bundled(), false),
        })
        .1
}

pub(crate) fn patterns() -> &'static Patterns {
    &ACTIVE.get_or_init(|| (bundled(), false)).0
}

#[test]
fn pattern_edits_are_validated_as_a_unit() {
    let mut data: PatternData = serde_json::from_str(DEFAULT_PATTERNS).unwrap();
    data.notices = vec!["custom notice".into()];
    let rules = data.compile().unwrap();
    assert!(rules.notices.is_match("custom notice"));
    assert!(!rules.notices.is_match("Update available"));
    let mut data: PatternData = serde_json::from_str(DEFAULT_PATTERNS).unwrap();
    data.options.push("[".into());
    assert!(data.compile().is_none());
}

#[test]
fn saved_patterns_ignore_unused_fields_and_keep_custom_rules() {
    let mut file: serde_json::Value = serde_json::from_str(DEFAULT_PATTERNS).unwrap();
    let fields = file.as_object_mut().unwrap();
    fields.remove("folds");
    fields.insert("progress".into(), serde_json::json!(["["]));
    fields.insert("effects".into(), serde_json::json!("["));
    fields.insert("answers".into(), serde_json::json!(["^custom$"]));
    let rules = serde_json::from_value::<PatternData>(file)
        .unwrap()
        .compile()
        .unwrap();
    assert!(rules.answers.is_match("custom"));
    assert!(rules.folds["codex"][0].heading.is_match("• Ran command"));
}

#[test]
fn composer_marks_are_data_with_bundled_fallback() {
    let mut file: serde_json::Value = serde_json::from_str(DEFAULT_PATTERNS).unwrap();
    let fields = file.as_object_mut().unwrap();
    fields.remove("composer");
    fields.remove("selection");
    fields.remove("radio");
    let old = serde_json::from_value::<PatternData>(file.clone()).unwrap().compile().unwrap();
    assert_eq!(old.composer_tail("❯ draft"), Some(" draft"));
    assert_eq!(old.strip_marks("  │ › 1. Yes"), "1. Yes");
    file["composer"] = serde_json::json!(["◆"]);
    let custom = serde_json::from_value::<PatternData>(file.clone()).unwrap().compile().unwrap();
    assert_eq!(custom.composer_tail("◆ draft"), Some(" draft"));
    assert_eq!(custom.composer_tail("❯ draft"), None);
    for bad in [serde_json::json!([]), serde_json::json!(["a b"]), serde_json::json!(["long"])] {
        file["composer"] = bad;
        assert!(serde_json::from_value::<PatternData>(file.clone()).unwrap().compile().is_none());
    }
}

#[test]
fn launchers_saved_by_older_versions_are_ignored() {
    let mut file: serde_json::Value = serde_json::from_str(DEFAULT_PATTERNS).unwrap();
    file.as_object_mut().unwrap().insert("launchers".into(), serde_json::json!(["(?i)^claude$"]));
    assert!(serde_json::from_value::<PatternData>(file).unwrap().compile().is_some());
}
