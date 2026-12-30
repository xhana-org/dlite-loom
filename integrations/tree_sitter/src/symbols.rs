//! Symbols by the adapter's `tags.scm`, imports by its `imports.scm` and local scopes by its `locals.scm`. Nothing
//! here knows a language: what a language has is what its queries capture.

use super::{Adapter, Grammar, Languages, LIMIT};
use loom_contract::{CodeSyntax, FileSymbols, Point, Tag, TagRole};
use std::{collections::HashSet, ops::Range, path::Path};
use tree_sitter::{Query, QueryCursor, StreamingIterator, Tree};

/// A compiled `tags.scm`, with what each of its captures means.
pub(crate) struct Tags {
    query: Query,
    /// The `@name` capture: where the symbol's name stands.
    name: Option<u32>,
    /// Per capture, the role and kind it marks: `definition.<kind>`, `reference.<kind>`, `reference.implementation`.
    roles: Vec<Option<(TagRole, String)>>,
}

impl Tags {
    pub(crate) fn new(query: Query) -> Self {
        let names = query.capture_names();
        let name = names.iter().position(|n| *n == "name").map(|i| i as u32);
        let roles = names.iter().map(|n| {
            if *n == "reference.implementation" { Some((TagRole::Implementation, "implementation".to_owned())) }
            else if let Some(kind) = n.strip_prefix("definition.") { Some((TagRole::Definition, kind.to_owned())) }
            else { n.strip_prefix("reference.").map(|kind| (TagRole::Reference, kind.to_owned())) }
        }).collect();
        Self { query, name, roles }
    }
}

/// A text's lines, to turn bytes into [`Point`]s and back.
struct Lines<'a> {
    text: &'a str,
    starts: Vec<usize>,
}

impl<'a> Lines<'a> {
    fn new(text: &'a str) -> Self {
        Self { text, starts: std::iter::once(0).chain(text.match_indices('\n').map(|(i, _)| i + 1)).collect() }
    }

    fn point(&self, byte: usize) -> Point {
        let line = self.starts.partition_point(|&s| s <= byte) - 1;
        let column = self.text[self.starts[line]..byte].encode_utf16().count();
        Point { line: line as u32, column: column as u32 }
    }

    /// The byte at `at`, or the end of its line when the column is past it.
    fn byte(&self, at: Point) -> Option<usize> {
        let start = *self.starts.get(at.line as usize)?;
        let end = self.starts.get(at.line as usize + 1).map_or(self.text.len(), |next| next - 1);
        let mut units = 0;
        for (i, ch) in self.text[start..end].char_indices() {
            if units >= at.column as usize { return Some(start + i); }
            units += ch.len_utf16();
        }
        Some(end)
    }
}

/// What an import is, as written: the text without the quotes or brackets around it.
fn written(text: &str) -> &str {
    text.trim().trim_matches(|c| matches!(c, '"' | '\'' | '`' | '<' | '>')).trim()
}

impl Languages {
    fn adapter_of(&self, path: &Path) -> Option<&Adapter> {
        self.find(&path.to_string_lossy())
    }

    fn tree(&self, grammar: &Grammar, text: &str) -> Option<Tree> {
        self.parse(|parser| {
            parser.set_language(&grammar.language).ok()?;
            parser.parse(text, None)
        })
    }
}

impl CodeSyntax<Path> for Languages {
    type Text = String;
    type Tags = Vec<Tag<String>>;
    type Imports = Vec<String>;
    type Names = Vec<String>;

    fn navigable(&self, path: &Path) -> bool {
        self.adapter_of(path).is_some_and(|a| a.navigable)
    }

    fn language(&self, path: &Path) -> Option<String> {
        self.adapter_of(path).map(|a| a.manifest.name.clone())
    }

    fn symbols(&self, path: &Path, text: &str) -> Option<FileSymbols<Vec<Tag<String>>, Vec<String>>> {
        if text.len() > LIMIT { return None; }
        let grammar = self.adapter_of(path).filter(|a| a.navigable).and_then(|a| self.grammar(a))?;
        let tags = grammar.tags.as_ref()?;
        let tree = self.tree(&grammar, text)?;
        let (lines, bytes) = (Lines::new(text), text.as_bytes());
        // One node tagged by two patterns (a method that is also a function) is one tag: the first pattern's.
        let mut seen = HashSet::new();
        let mut found = Vec::new();
        let mut cursor = QueryCursor::new();
        let mut matches = cursor.matches(&tags.query, tree.root_node(), bytes);
        while let Some(m) = matches.next() {
            let name = m.captures().iter().find(|c| Some(c.index) == tags.name);
            let role = m.captures().iter().find_map(|c| tags.roles[c.index as usize].clone());
            let (Some(name), Some((role, kind))) = (name, role) else { continue };
            let Ok(text) = name.node.utf8_text(bytes) else { continue };
            let at = lines.point(name.node.start_byte());
            if !text.is_empty() && seen.insert((role, text, at)) {
                found.push(Tag { role, kind, name: text.to_owned(), at });
            }
        }
        let mut imports = Vec::new();
        if let Some(query) = &grammar.imports {
            let import = query.capture_names().iter().position(|n| *n == "import").map(|i| i as u32);
            let mut cursor = QueryCursor::new();
            let mut captures = cursor.captures(query, tree.root_node(), bytes);
            while let Some((m, i)) = captures.next() {
                let c = m.captures()[*i];
                if Some(c.index) != import { continue; }
                let Ok(text) = c.node.utf8_text(bytes) else { continue };
                let text = written(text);
                if !text.is_empty() && !imports.iter().any(|known| known == text) { imports.push(text.to_owned()); }
            }
        }
        Some(FileSymbols { tags: found, imports })
    }

    fn local_definition(&self, path: &Path, text: &str, at: Point) -> Option<Point> {
        if text.len() > LIMIT { return None; }
        let grammar = self.adapter_of(path).and_then(|a| self.grammar(a))?;
        let locals = grammar.locals.as_ref()?;
        let tree = self.tree(&grammar, text)?;
        let (lines, bytes) = (Lines::new(text), text.as_bytes());
        let here = lines.byte(at)?;
        let name = tree.root_node().descendant_for_byte_range(here, here)?.utf8_text(bytes).ok()?;
        let names = locals.capture_names();
        // The whole text is a scope too, for definitions outside every one the query names.
        let mut scopes: Vec<Range<usize>> = vec![0..text.len() + 1];
        let mut definitions = Vec::new();
        let mut cursor = QueryCursor::new();
        let mut matches = cursor.matches(locals, tree.root_node(), bytes);
        while let Some(m) = matches.next() {
            for c in m.captures() {
                let capture = names[c.index as usize];
                if capture == "local.scope" { scopes.push(c.node.byte_range()); }
                else if capture.starts_with("local.definition") && c.node.utf8_text(bytes) == Ok(name) { definitions.push(c.node.start_byte()); }
            }
        }
        let innermost = |byte: usize| scopes.iter().filter(|s| s.start <= byte && byte < s.end).min_by_key(|s| s.len()).cloned();
        // A definition reaches what its innermost scope holds; of those reaching here, the narrowest scope's, and in
        // it the last before here (or else the first after: a name may be used before it is declared).
        definitions.into_iter()
            .filter_map(|def| innermost(def).filter(|scope| scope.start <= here && here < scope.end).map(|scope| (def, scope.len())))
            .min_by_key(|&(def, width)| (width, def > here, if def <= here { here - def } else { def - here }))
            .map(|(def, _)| lines.point(def))
    }

    fn index_names(&self, path: &Path) -> Vec<String> {
        self.adapter_of(path).map(|a| a.manifest.index_names.clone()).unwrap_or_default()
    }

    fn generation(&self) -> u64 {
        self.generation
    }
}
