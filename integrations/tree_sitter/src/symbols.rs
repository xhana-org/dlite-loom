//! Definitions and implementations by the adapter's `tags.scm`, imports by its `imports.scm`, local scopes by its
//! `locals.scm`, and references by the syntax tree itself: every name in it outside comments, strings and literals
//! (but inside what a string interpolates), where nothing is defined; one inside the statement an import stands in
//! (`use a::Foo;`, `import { Foo } from "./foo"`) is of kind `import`. Nothing here knows a language.

use super::{Adapter, Grammar, Languages, LIMIT};
use loom_contract::{CodeSyntax, FileSymbols, Point, Tag, TagRole};
use std::{collections::{HashMap, HashSet}, ops::Range, path::Path};
use tree_sitter::{Node, Query, QueryCursor, StreamingIterator, Tree};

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

/// Subtrees with no names of the program in them, by the words tree-sitter grammars name them with.
fn closed(kind: &str) -> bool {
    ["comment", "char", "regex", "number", "integer", "float"].iter().any(|w| kind.contains(w))
}

/// Subtrees whose own words are text, not names, but whose inner nodes may be code again (`${x}`, `{x}`, `#{x}`).
fn quoted(kind: &str) -> bool {
    ["string", "literal", "heredoc"].iter().any(|w| kind.contains(w))
}

/// Whether a leaf's text is a name: a letter, `_` or `$`, then those or digits.
fn is_name(text: &str) -> bool {
    let mut chars = text.chars();
    text.len() <= 128 && chars.next().is_some_and(|c| c.is_alphabetic() || c == '_' || c == '$')
        && chars.all(|c| c.is_alphanumeric() || c == '_' || c == '$')
}

/// Every named leaf of the tree that is a name, outside comments and literals, with the byte it starts at. In a
/// string a leaf is text, except one the grammar names an identifier (Kotlin's `$name`); a named inner node of a
/// string that is no string itself (an interpolation) is code. A leaf named for its own text (`self`, `true`,
/// `None`) is a word of the language, not a name.
fn names(tree: &Tree, bytes: &[u8], mut each: impl FnMut(&str, usize)) {
    let mut cursor = tree.walk();
    // Per node walked down through: whether its words are text.
    let mut text_above: Vec<bool> = Vec::new();
    'walk: loop {
        let node = cursor.node();
        let kind = node.kind();
        if !node.is_extra() && !closed(kind) {
            let above = text_above.last().copied().unwrap_or(false);
            let text = quoted(kind) || (above && (node.child_count() == 0 || !node.is_named()));
            if node.child_count() == 0 {
                if let Ok(word) = node.utf8_text(bytes) {
                    let named = node.is_named() && (!text || kind.contains("identifier"));
                    if named && is_name(word) && !word.eq_ignore_ascii_case(kind) { each(word, node.start_byte()); }
                }
            } else if cursor.goto_first_child() {
                text_above.push(text);
                continue;
            }
        }
        loop {
            if cursor.goto_next_sibling() { continue 'walk; }
            if !cursor.goto_parent() { break 'walk; }
            text_above.pop();
        }
    }
}

/// Whether a node is a statement that takes from elsewhere, by the words tree-sitter grammars name them with
/// (`use_declaration`, `import_from_statement`, `preproc_include`, `using_directive`, `require_once_expression`).
fn importing(kind: &str) -> bool {
    kind.split('_').any(|w| ["import", "export", "use", "using", "include", "require"].contains(&w))
}

/// The bytes of the statement an import stands in: from the import up to its nearest importing ancestor, then on
/// while the ancestors are importing too. An import with none (a `require()` call in an expression) has none.
fn statement(node: Node) -> Option<Range<usize>> {
    let mut up = node.parent();
    while let Some(n) = up.filter(|n| !importing(n.kind())) { up = n.parent(); }
    let mut top = up?;
    while let Some(parent) = top.parent().filter(|p| importing(p.kind())) { top = parent; }
    Some(top.byte_range())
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

    fn family(&self, path: &Path) -> Option<String> {
        self.adapter_of(path).map(|a| a.manifest.family.clone().unwrap_or_else(|| a.manifest.name.clone()))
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
            // The capture of the role is the whole declaration: where it ends is where it ends.
            let role = m.captures().iter().find_map(|c| tags.roles[c.index as usize].clone().map(|r| (r, c.node.end_position().row)));
            let (Some(name), Some(((role, kind), end))) = (name, role) else { continue };
            let Ok(text) = name.node.utf8_text(bytes) else { continue };
            let at = lines.point(name.node.start_byte());
            if !text.is_empty() && seen.insert((role, text, at)) {
                found.push(Tag { role, kind, name: text.to_owned(), at, end: (end as u32).max(at.line) });
            }
        }
        let mut imports = Vec::new();
        let mut statements: Vec<Range<usize>> = Vec::new();
        if let Some(query) = &grammar.imports {
            let import = query.capture_names().iter().position(|n| *n == "import").map(|i| i as u32);
            let mut cursor = QueryCursor::new();
            let mut captures = cursor.captures(query, tree.root_node(), bytes);
            while let Some((m, i)) = captures.next() {
                let c = m.captures()[*i];
                if Some(c.index) != import { continue; }
                if let Some(range) = statement(c.node).filter(|r| !statements.contains(r)) { statements.push(range); }
                let Ok(text) = c.node.utf8_text(bytes) else { continue };
                let text = written(text);
                if !text.is_empty() && !imports.iter().any(|known| known == text) { imports.push(text.to_owned()); }
            }
        }
        // References come from the tree; a place the tags also mark (a call) keeps their word for it.
        let labels: HashMap<Point, String> = found.iter().filter(|t| t.role == TagRole::Reference).map(|t| (t.at, t.kind.clone())).collect();
        found.retain(|t| t.role != TagRole::Reference);
        let defined: HashSet<Point> = found.iter().filter(|t| t.role == TagRole::Definition).map(|t| t.at).collect();
        names(&tree, bytes, |name, byte| {
            let at = lines.point(byte);
            if !defined.contains(&at) {
                let kind = labels.get(&at).cloned()
                    .unwrap_or_else(|| if statements.iter().any(|s| s.contains(&byte)) { "import" } else { "name" }.to_owned());
                found.push(Tag { role: TagRole::Reference, kind, name: name.to_owned(), at, end: at.line });
            }
        });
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
