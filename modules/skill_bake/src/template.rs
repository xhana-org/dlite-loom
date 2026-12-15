use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Clone, Serialize)]
pub struct SlotItem {
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delivery: Option<String>,
}

#[derive(Serialize)]
pub struct Issue {
    pub code: &'static str,
    pub key: String,
    pub line: usize,
    pub column: usize,
}

#[derive(Default, Serialize)]
pub struct Output {
    pub text: String,
    pub slots: BTreeMap<String, Vec<SlotItem>>,
    pub issues: Vec<Issue>,
}

impl Output {
    pub fn issue(&mut self, code: &'static str, key: &str, line: usize, column: usize) {
        self.issues.push(Issue {
            code,
            key: key.into(),
            line,
            column,
        });
    }
}
