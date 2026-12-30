//! Syntax by tree-sitter, from language adapters: folders holding a `language.toml`, a WASM grammar (zstd-packed or
//! not) and its queries. A grammar is read the first time a file of its language is asked about; one nobody asks about
//! is never loaded. Loaded grammars are shared, and every caller parses with a parser of its own, so a long parse never
//! holds up another.

use serde::Deserialize;
use std::{
    collections::HashMap,
    fs,
    io::Read,
    ops::Range,
    path::PathBuf,
    sync::{Arc, Mutex, OnceLock, PoisonError},
};
use tree_sitter::{wasmtime::Engine, Language, Parser, Query, QueryCursor, StreamingIterator, WasmStore};

pub type Result<T> = std::result::Result<T, &'static str>;

/// The largest text parsed.
pub const LIMIT: usize = 2 * 1024 * 1024;
/// Idle parsers kept for the next caller.
const KEPT: usize = 8;

/// What a highlighted piece of text is. The order is the UI's (`SYNTAX_KINDS` in `ui/shared/syntaxKinds.ts`): a
/// span names its kind by its place in it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Kind {
    Link,
    String,
    Comment,
    Constant,
    Keyword,
    Parameter,
    Function,
    Inserted,
    Deleted,
    Changed,
}

impl Kind {
    pub const ALL: [Kind; 10] = [Kind::Link, Kind::String, Kind::Comment, Kind::Constant, Kind::Keyword, Kind::Parameter,
        Kind::Function, Kind::Inserted, Kind::Deleted, Kind::Changed];

    /// The kind a highlight capture shows as; None for text in the plain color.
    fn of(capture: &str) -> Option<Kind> {
        let head = |prefix: &str| capture == prefix || capture.starts_with(&format!("{prefix}."));
        Some(match capture {
            _ if head("comment") => Kind::Comment,
            _ if head("text.uri") || head("markup.link") || head("string.special.url") || head("string.special.uri") => Kind::Link,
            _ if head("string") || head("character") || head("escape") || head("text.literal") || head("markup.raw") => Kind::String,
            _ if head("constant") || head("number") || head("float") || head("boolean") => Kind::Constant,
            _ if head("keyword") || head("conditional") || head("repeat") || head("include") || head("exception")
                || head("storageclass") || head("tag") || head("text.title") || head("markup.heading") => Kind::Keyword,
            _ if head("variable.parameter") || head("parameter") || head("attribute") => Kind::Parameter,
            _ if head("function") || head("method") || head("constructor") || head("type") => Kind::Function,
            _ if head("markup.inserted") || head("diff.plus") => Kind::Inserted,
            _ if head("markup.deleted") || head("diff.minus") => Kind::Deleted,
            _ if head("markup.changed") || head("diff.delta") => Kind::Changed,
            _ => return None,
        })
    }
}

/// An adapter's `language.toml`. Fields it does not know are read past.
#[derive(Deserialize)]
struct Manifest {
    name: String,
    /// The grammar's own name: its WASM exports `tree_sitter_<symbol_name>`.
    symbol_name: String,
    /// The grammar file, beside the manifest; `.zst` when packed.
    grammar: String,
    #[serde(default)]
    aliases: Vec<String>,
    #[serde(default)]
    extensions: Vec<String>,
    /// Whole file names, as `Makefile`.
    #[serde(default)]
    files: Vec<String>,
    /// File names without extension that stand for their folder when it is imported (`index`, `mod`); `*` for all.
    #[serde(default)]
    index_names: Vec<String>,
    /// Languages whose files name each other's symbols share one (`javascript` for TypeScript and TSX); else `name`.
    #[serde(default)]
    family: Option<String>,
}

struct Adapter {
    dir: PathBuf,
    manifest: Manifest,
    /// It has a `tags.scm`: symbols can be read from its files.
    navigable: bool,
    /// Filled the first time the language is asked about; None for good when it does not load.
    grammar: OnceLock<Option<Arc<Grammar>>>,
}

struct Grammar {
    language: Language,
    highlights: Query,
    /// Per capture of `highlights`, the kind it shows as.
    kinds: Vec<Option<Kind>>,
    /// The optional queries; one that does not compile is left out, the rest of the language still works.
    tags: Option<symbols::Tags>,
    locals: Option<Query>,
    imports: Option<Query>,
}

pub struct Languages {
    engine: Engine,
    adapters: Vec<Adapter>,
    /// Lowercase alias, `.<extension>` or `/<file name>` → adapter.
    keys: HashMap<String, usize>,
    /// Loads grammars; grammars loaded in it serve every parser's store.
    loader: Mutex<Option<WasmStore>>,
    idle: Mutex<Vec<Parser>>,
    /// Every set of adapters read is a new one: what was read with another set is stale.
    generation: u64,
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Languages {
    /// The adapters in `dirs`, each a folder of adapter folders. Where two have one name, the later folder's wins.
    pub fn new(dirs: &[PathBuf]) -> Self {
        let mut adapters: Vec<Adapter> = Vec::new();
        for dir in dirs {
            let Ok(entries) = fs::read_dir(dir) else { continue };
            let mut found: Vec<PathBuf> = entries.flatten().map(|e| e.path()).filter(|p| p.join("language.toml").is_file()).collect();
            found.sort();
            for dir in found {
                let Some(manifest) = fs::read_to_string(dir.join("language.toml")).ok()
                    .and_then(|text| toml_edit::de::from_str::<Manifest>(&text).ok()) else { continue };
                adapters.retain(|a| a.manifest.name != manifest.name);
                let navigable = dir.join("tags.scm").is_file();
                adapters.push(Adapter { dir, manifest, navigable, grammar: OnceLock::new() });
            }
        }
        let mut keys = HashMap::new();
        for (i, a) in adapters.iter().enumerate() {
            let m = &a.manifest;
            for key in std::iter::once(m.name.to_lowercase()).chain(m.aliases.iter().map(|k| k.to_lowercase()))
                .chain(m.extensions.iter().map(|e| format!(".{}", e.to_lowercase())))
                .chain(m.files.iter().map(|f| format!("/{f}"))) {
                keys.insert(key, i);
            }
        }
        static SETS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
        let generation = SETS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        Self { engine: Engine::default(), adapters, keys, loader: Mutex::new(None), idle: Mutex::new(Vec::new()), generation }
    }

    /// The adapter for a language name or alias, or else for a file path by its name, then its extension.
    fn find(&self, path_or_name: &str) -> Option<&Adapter> {
        let key = path_or_name.trim();
        let name = key.rsplit(['/', '\\']).next().unwrap_or(key);
        let by_ext = || name.rsplit_once('.').filter(|(stem, _)| !stem.is_empty()).and_then(|(_, ext)| self.keys.get(&format!(".{}", ext.to_lowercase())));
        self.keys.get(&key.to_lowercase()).or_else(|| self.keys.get(&format!("/{name}"))).or_else(by_ext)
            .map(|&i| &self.adapters[i])
    }

    fn grammar(&self, adapter: &Adapter) -> Option<Arc<Grammar>> {
        adapter.grammar.get_or_init(|| self.load(adapter).map(Arc::new)).clone()
    }

    fn load(&self, adapter: &Adapter) -> Option<Grammar> {
        let m = &adapter.manifest;
        let file = adapter.dir.join(&m.grammar);
        let mut bytes = fs::read(&file).ok()?;
        if file.extension().is_some_and(|e| e == "zst") {
            let mut plain = Vec::new();
            ruzstd::decoding::StreamingDecoder::new(bytes.as_slice()).ok()?.read_to_end(&mut plain).ok()?;
            bytes = plain;
        }
        let language = {
            let mut loader = lock(&self.loader);
            if loader.is_none() { *loader = WasmStore::new(&self.engine).ok(); }
            loader.as_mut()?.load_language(&m.symbol_name, &bytes).ok()?
        };
        let text = fs::read_to_string(adapter.dir.join("highlights.scm")).unwrap_or_default();
        let highlights = Query::new(&language, &text).ok()?;
        let kinds = highlights.capture_names().iter().map(|name| Kind::of(name)).collect();
        let optional = |file: &str| fs::read_to_string(adapter.dir.join(file)).ok().and_then(|text| Query::new(&language, &text).ok());
        let tags = optional("tags.scm").map(symbols::Tags::new);
        let (locals, imports) = (optional("locals.scm"), optional("imports.scm"));
        Some(Grammar { language, highlights, kinds, tags, locals, imports })
    }

    /// Runs `work` with a parser no one else is using.
    fn parse<R>(&self, work: impl FnOnce(&mut Parser) -> Option<R>) -> Option<R> {
        let popped = lock(&self.idle).pop();
        let mut parser = match popped {
            Some(parser) => parser,
            None => {
                let mut parser = Parser::new();
                parser.set_wasm_store(WasmStore::new(&self.engine).ok()?).ok()?;
                parser
            }
        };
        let done = work(&mut parser);
        let mut idle = lock(&self.idle);
        if idle.len() < KEPT { idle.push(parser); }
        done
    }

    /// The syntax of lines `lines` (from 0) of `text`, a list per line of `[start, end, kind]` triples laid flat: UTF-16
    /// offsets in the line, and the place of the kind in [`Kind::ALL`]. None when no adapter knows the language or its
    /// grammar does not load.
    pub fn highlight(&self, path_or_name: &str, text: &str, lines: Range<usize>) -> Result<Option<Vec<Vec<u32>>>> {
        if text.len() > LIMIT { return Err("large"); }
        let Some(grammar) = self.find(path_or_name).and_then(|a| self.grammar(a)) else { return Ok(None) };
        let starts: Vec<usize> = std::iter::once(0).chain(text.match_indices('\n').map(|(i, _)| i + 1)).collect();
        let lines = lines.start.min(starts.len())..lines.end.min(starts.len());
        let line_end = |n: usize| starts.get(n + 1).map_or(text.len(), |next| next - 1);
        Ok(self.parse(|parser| {
            parser.set_language(&grammar.language).ok()?;
            let tree = parser.parse(text, None)?;
            if lines.is_empty() { return Some(Vec::new()); }
            let (from, to) = (starts[lines.start], line_end(lines.end - 1));
            // Every capture, outer before inner. For one node a later pattern goes over an earlier one, as the
            // queries are written (a plain `(identifier) @variable` first, the particular ones after), but one in
            // the plain color never takes a color away: a grammar's queries may come before the ones it borrows.
            let mut found = Vec::new();
            let mut cursor = QueryCursor::new();
            cursor.set_byte_range(from..to);
            let mut captures = cursor.captures(&grammar.highlights, tree.root_node(), text.as_bytes());
            while let Some((m, i)) = captures.next() {
                let c = m.captures()[*i];
                found.push((c.node.start_byte(), c.node.end_byte(), m.pattern_index, grammar.kinds[c.index as usize]));
            }
            found.sort_by_key(|&(start, end, pattern, _)| (start, std::cmp::Reverse(end), pattern));
            found.dedup_by(|later, kept| {
                let same = (later.0, later.1) == (kept.0, kept.1);
                if same && later.3.is_some() { kept.3 = later.3; }
                same
            });
            // A kind per byte of the lines asked for, inner captures painted over outer ones.
            let mut paint = vec![0u8; to - from];
            for (start, end, _, kind) in found {
                let (start, end) = (start.clamp(from, to) - from, end.clamp(from, to) - from);
                paint[start..end].fill(kind.map_or(0, |k| k as u8 + 1));
            }
            Some(lines.map(|n| spans(&text[starts[n]..line_end(n)], &paint[starts[n] - from..line_end(n) - from])).collect())
        }))
    }
}

/// One line's painted bytes as `[start, end, kind]` triples in UTF-16 units.
fn spans(line: &str, paint: &[u8]) -> Vec<u32> {
    let mut out: Vec<u32> = Vec::new();
    let mut at = 0u32;
    for (byte, ch) in line.char_indices() {
        let width = ch.len_utf16() as u32;
        let kind = paint[byte];
        if kind != 0 && ch != '\r' {
            let n = out.len();
            if n >= 3 && out[n - 2] == at && out[n - 1] == u32::from(kind - 1) { out[n - 2] = at + width; }
            else { out.extend([at, at + width, u32::from(kind - 1)]); }
        }
        at += width;
    }
    out
}

mod symbols;

#[cfg(test)]
mod tests;
