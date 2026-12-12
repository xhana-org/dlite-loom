use regex::{RegexSet, RegexSetBuilder};
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

pub const DEFAULT_PATTERNS: &str = include_str!("../assets/terminal-patterns.json");

#[derive(Deserialize, Serialize)]
pub struct PatternData {
    version: u32,
    notices: Vec<String>,
    options: Vec<String>,
    navigation: Vec<String>,
    answers: Vec<String>,
}

pub(crate) struct Patterns {
    pub notices: RegexSet,
    pub options: RegexSet,
    pub navigation: RegexSet,
    pub answers: RegexSet,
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
        Some(Patterns {
            notices: set(self.notices)?,
            options: set(self.options)?,
            navigation: set(self.navigation)?,
            answers: set(self.answers)?,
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
    fields.insert("progress".into(), serde_json::json!(["["]));
    fields.insert("effects".into(), serde_json::json!("["));
    fields.insert("answers".into(), serde_json::json!(["^custom$"]));
    let rules = serde_json::from_value::<PatternData>(file)
        .unwrap()
        .compile()
        .unwrap();
    assert!(rules.answers.is_match("custom"));
}

#[test]
fn launchers_saved_by_older_versions_are_ignored() {
    let mut file: serde_json::Value = serde_json::from_str(DEFAULT_PATTERNS).unwrap();
    file.as_object_mut().unwrap().insert("launchers".into(), serde_json::json!(["(?i)^claude$"]));
    assert!(serde_json::from_value::<PatternData>(file).unwrap().compile().is_some());
}
