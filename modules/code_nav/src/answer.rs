//! What a question found, with the lines around each place, for the screen (JSON) and for agents (text).

use super::{Ranked, Site};
use loom_contract::{Point, SourceFiles};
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
    /// References left out of `total`: not linked to the definitions, or of another language family.
    pub other: usize,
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
    Found { name: ranked.name, total, hits, other: ranked.other }
}

/// One thing a file defines or implements: how many of the others before it hold it, its lines (from 0), its kind,
/// the line it starts on, and how many it holds that are left out of a collapsed outline.
#[derive(Serialize, Debug)]
pub struct Part {
    pub depth: usize,
    pub line: u32,
    pub end: u32,
    pub kind: String,
    pub text: String,
    pub held: usize,
}

/// A file's definitions and implementations, in its order. When there are more than the limit, only the top-level
/// ones (`collapsed`), each with the count of what it holds.
#[derive(Serialize, Debug)]
pub struct Outline {
    pub file: String,
    /// Parts there are; `parts` holds the first of them.
    pub total: usize,
    pub collapsed: bool,
    /// Top-level parts there are.
    pub top: usize,
    pub parts: Vec<Part>,
}

/// The parts of `file` in order, each held by those before it whose lines hold its own and more; all of them when
/// they are `limit` or fewer, else the first `limit` top-level ones.
pub(crate) fn outline<F: SourceFiles<Path, Text = String>>(files: &F, root: &Path, file: String, mut declared: Vec<(String, Point, u32)>, limit: usize) -> Outline {
    declared.sort_by_key(|&(_, at, end)| (at.line, at.column, std::cmp::Reverse(end)));
    declared.dedup_by(|a, b| (a.1, a.2) == (b.1, b.2));
    let total = declared.len();
    let text = files.read(&root.join(&file)).unwrap_or_default();
    let rows: Vec<&str> = text.lines().collect();
    let holds = |outer: (u32, u32), inner: (u32, u32)| outer.0 <= inner.0 && inner.1 <= outer.1 && outer != inner;
    let mut open: Vec<(u32, u32)> = Vec::new();
    let mut parts: Vec<Part> = declared.into_iter().map(|(kind, at, end)| {
        let lines = (at.line, end);
        while open.last().is_some_and(|&outer| !holds(outer, lines)) { open.pop(); }
        let depth = open.len();
        open.push(lines);
        let text = rows.get(at.line as usize).map(|r| r.trim().chars().take(WIDE).collect()).unwrap_or_default();
        Part { depth, line: at.line, end, kind, text, held: 0 }
    }).collect();
    let top = parts.iter().filter(|p| p.depth == 0).count();
    // A file with nothing nested has nothing to collapse: it is cut like a list.
    let collapsed = total > limit && top < total;
    if collapsed {
        let mut tops: Vec<Part> = Vec::new();
        for part in parts {
            match tops.last_mut() {
                Some(last) if part.depth > 0 => last.held += 1,
                _ => tops.push(part),
            }
        }
        parts = tops;
    }
    parts.truncate(limit);
    Outline { file, total, collapsed, top, parts }
}

impl Outline {
    /// The outline as an agent reads it: a head line, then per part, indented by what holds it, `start-end` (or the
    /// line alone, from 1), its kind and its first line, and in a collapsed outline `(+K)` for the K it holds; a last
    /// line counts what is left out and how to see it all.
    pub fn for_agents(&self) -> String {
        if self.parts.is_empty() { return format!("outline {}: none", self.file); }
        let shown = self.parts.len();
        let count = match (self.collapsed, self.top > shown) {
            (false, _) if self.total > shown => format!("{shown} of {}", self.total),
            (false, _) => self.total.to_string(),
            (true, false) => format!("{shown} top-level of {}", self.total),
            (true, true) => format!("{shown} of {} top-level, {} in all", self.top, self.total),
        };
        let mut out = format!("outline {} ({count})", self.file);
        for part in &self.parts {
            let lines = if part.end > part.line { format!("{}-{}", part.line + 1, part.end + 1) } else { (part.line + 1).to_string() };
            let held = if part.held > 0 { format!(" (+{})", part.held) } else { String::new() };
            out += &format!("\n{}{lines} {} {}{held}", "  ".repeat(part.depth), part.kind, part.text);
        }
        if self.collapsed {
            let more = if self.top > shown { format!("+{} more top-level; ", self.top - shown) } else { String::new() };
            out += &format!("\n... ({more}nested items collapsed; pass -n {} for full)", self.total);
        } else if self.total > shown {
            out += &format!("\n... (+{} more, pass -n)", self.total - shown);
        }
        out
    }
}

impl Found {
    /// The answer as an agent reads it, `word` being what was asked (`def`, `ref`, `impl`): a head line, then per
    /// place `file:line:column kind tier` (from 1), or `file:start-end` for a declaration over more lines, and its
    /// lines, the name's marked `>`; a last line counts the places cut by the limit and the references left out.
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
        let more = (self.total > self.hits.len()).then(|| format!("+{} more, pass -n", self.total - self.hits.len()));
        let other = (self.other > 0).then(|| format!("+{} other, pass --all", self.other));
        let left: Vec<String> = more.into_iter().chain(other).collect();
        if !left.is_empty() { out += &format!("\n... ({})", left.join("; ")); }
        out
    }
}
