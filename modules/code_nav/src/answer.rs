//! What a question found, with the lines around each place, for the screen (JSON) and for agents (text).

use super::{Ranked, Site};
use loom_contract::SourceFiles;
use serde::Serialize;
use std::{collections::HashMap, path::Path};

/// A line of a snippet longer than this is cut.
const WIDE: usize = 200;
/// A declaration this many lines long or shorter is shown whole; a longer one by its first [`HEAD`] lines.
const WHOLE: u32 = 6;
const HEAD: u32 = 4;

/// Why a place is where it is in the list. Definitions: `local`, `file`, `imported`, `folder`, `workspace`;
/// references and implementations: `importer`, `file`, `other`.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Tier {
    /// Defined in a scope around the place asked from.
    Local,
    /// In a file that imports a definition's file.
    Importer,
    /// In the file asked from, or a definition's own file.
    File,
    /// In a file the asking file imports.
    Imported,
    /// In the asking file's folder.
    Folder,
    Workspace,
    Other,
}

impl Tier {
    fn word(self) -> &'static str {
        match self {
            Tier::Local => "local",
            Tier::Importer => "importer",
            Tier::File => "file",
            Tier::Imported => "imported",
            Tier::Folder => "folder",
            Tier::Workspace => "workspace",
            Tier::Other => "other",
        }
    }
}

/// One place: relative file, line and column from 0 (UTF-16), the last line of its declaration or implementation
/// (`line` for a reference), the tag's kind, and lines of it from `first`.
#[derive(Serialize, Debug)]
pub struct Hit {
    pub file: String,
    pub line: u32,
    pub column: u32,
    pub end: u32,
    pub kind: String,
    pub tier: Tier,
    pub first: u32,
    pub lines: Vec<String>,
}

#[derive(Serialize, Debug)]
pub struct Found {
    pub name: String,
    /// Places there are; `hits` holds the first of them.
    pub total: usize,
    pub hits: Vec<Hit>,
}

/// The places with their lines. `whole` (definitions, implementations): a short declaration whole, a long one by its
/// head; otherwise (references) the line with one around it.
pub(crate) fn found<F: SourceFiles<Path, Text = String>>(files: &F, root: &Path, ranked: Ranked, limit: usize, whole: bool) -> Found {
    let total = ranked.hits.len();
    let mut texts: HashMap<String, Option<String>> = HashMap::new();
    let hits = ranked.hits.into_iter().take(limit).map(|(tier, Site { file, at, kind, end })| {
        let text = texts.entry(file.clone()).or_insert_with(|| files.read(&root.join(&file)));
        let span = end.saturating_sub(at.line) + 1;
        let (first, count) = if whole { (at.line, if span <= WHOLE { span } else { HEAD }) }
            else { let first = at.line.saturating_sub(1); (first, at.line - first + 2) };
        let lines = text.as_deref().map(|t| t.lines().skip(first as usize).take(count as usize)
            .map(|l| l.trim_end().chars().take(WIDE).collect()).collect()).unwrap_or_default();
        Hit { file, line: at.line, column: at.column, end, kind, tier, first, lines }
    }).collect();
    Found { name: ranked.name, total, hits }
}

/// The UTF-16 column of the first name in `row`.
pub(crate) fn first_name(row: &str) -> Option<u32> {
    let mut units = 0;
    for c in row.chars() {
        if c.is_alphabetic() || c == '_' || c == '$' { return Some(units); }
        units += c.len_utf16() as u32;
    }
    None
}

/// The name at UTF-16 `column` of `row` (or just before it), and the column it starts at.
pub(crate) fn word_at(row: &str, column: u32) -> Option<(String, u32)> {
    let part = |c: char| c.is_alphanumeric() || c == '_' || c == '$';
    let mut chars = Vec::new();
    let mut units = 0;
    for c in row.chars() {
        chars.push((units, c));
        units += c.len_utf16() as u32;
    }
    let mut i = chars.iter().position(|&(start, c)| column < start + c.len_utf16() as u32).unwrap_or(chars.len());
    if !chars.get(i).is_some_and(|&(_, c)| part(c)) {
        i = i.checked_sub(1).filter(|&j| part(chars[j].1))?;
    }
    let start = (0..=i).rev().take_while(|&j| part(chars[j].1)).last()?;
    let end = (i..chars.len()).take_while(|&j| part(chars[j].1)).last()?;
    Some((chars[start..=end].iter().map(|&(_, c)| c).collect(), chars[start].0))
}

impl Found {
    /// The answer as an agent reads it, `word` being what was asked (`def`, `ref`, `impl`): a head line, then per
    /// place `file:line:column kind tier` (from 1), or `file:start-end` for a declaration over more lines, and its
    /// lines, the name's marked `>`; a last line counts the places left out.
    pub fn for_agents(&self, word: &str) -> String {
        if self.hits.is_empty() { return format!("{word} {}: none", self.name); }
        let count = if self.total > self.hits.len() { format!("{} of {}", self.hits.len(), self.total) } else { self.total.to_string() };
        let mut out = format!("{word} {} ({count})", self.name);
        for hit in &self.hits {
            let place = if hit.end > hit.line { format!("{}-{}", hit.line + 1, hit.end + 1) } else { format!("{}:{}", hit.line + 1, hit.column + 1) };
            out += &format!("\n{}:{place} {} {}", hit.file, hit.kind, hit.tier.word());
            let width = (hit.first as usize + hit.lines.len()).to_string().len();
            for (n, line) in hit.lines.iter().enumerate() {
                let number = hit.first as usize + n;
                let mark = if number == hit.line as usize { '>' } else { ' ' };
                out += &format!("\n{mark} {:>width$} {line}", number + 1);
            }
        }
        if self.total > self.hits.len() { out += &format!("\n... (+{} more, pass -n)", self.total - self.hits.len()); }
        out
    }
}
