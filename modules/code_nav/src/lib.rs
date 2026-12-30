//! Code navigation over a folder tree: where a symbol is defined, referenced and implemented. Every rule of a
//! language is its adapter's data, read through [`CodeSyntax`]; this module ranks what the adapters tag, by scope
//! and by the imports between files. A tree is indexed the first time it is asked about, kept in memory, and
//! brought up to date from what its watch heard at the next question.

mod answer;
mod imports;
#[cfg(test)]
mod tests;

pub use answer::{Found, Hit, Outline, Part, Tier};

use imports::{folder, nearness, Paths};
use loom_contract::{CodeSyntax, FileWatch, Point, SourceFiles, Tag, TagRole, WatchScope};
use std::{
    collections::{HashMap, HashSet},
    panic::{catch_unwind, AssertUnwindSafe},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, PoisonError, RwLock},
    time::{Duration, Instant},
};

pub type Result<T> = std::result::Result<T, &'static str>;

/// Trees kept at once; the one asked about longest ago goes first.
const TREES: usize = 8;
/// A new file heard of lists the tree again, at most this often.
const RELIST: Duration = Duration::from_secs(2);
/// A tree that cannot be watched is read again whole when its index is older than this.
const UNWATCHED: Duration = Duration::from_secs(30);

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What a question is about: a name (ranked from a file when one is given), or the name at a place in a file.
#[derive(Clone, Debug)]
pub enum Ask {
    Name { name: String, from: Option<String> },
    At { file: String, line: u32, column: Option<u32> },
}

impl Ask {
    /// `target` as an agent writes it: `path:line[:column]` (from 1) when that file is in the tree, else a name;
    /// `context` is the file a name is asked from.
    pub fn read(root: &Path, target: &str, context: Option<&str>) -> Ask {
        let number = |text: &str| text.parse::<u32>().ok().filter(|&n| n > 0);
        // From the right, so a drive's `C:` stays in the path.
        let place = target.rsplit_once(':').and_then(|(rest, last)| {
            let last = number(last)?;
            match rest.rsplit_once(':').and_then(|(file, line)| Some((file, number(line)?))) {
                Some((file, line)) => Some((file, line, Some(last))),
                None => Some((rest, last, None)),
            }
        });
        match place {
            Some((file, line, column)) if root.join(file).is_file() =>
                Ask::At { file: file.to_owned(), line: line - 1, column: column.map(|c| c - 1) },
            _ => Ask::Name { name: target.to_owned(), from: context.map(str::to_owned) },
        }
    }
}

/// The tree a folder's code is indexed as: the nearest folder holding `.git`, itself or above, else the folder; so
/// asking from anywhere in a repository reads one index.
pub fn tree_root(folder: &Path) -> PathBuf {
    folder.ancestors().find(|dir| dir.join(".git").exists()).unwrap_or(folder).to_owned()
}

/// A place found, as an answer gives it.
#[derive(Clone)]
struct Site {
    file: String,
    at: Point,
    kind: String,
    /// Last line (from 0) of the declaration or implementation; the place's own for a reference.
    end: u32,
}

/// A place in the index, 16 bytes: its file and its kind by number. Every name of a tree has these.
#[derive(Clone, Copy)]
struct Spot {
    file: u32,
    at: Point,
    kind: u16,
}

/// A definition or implementation: a [`Spot`] and the last line (from 0) of what it marks, 20 bytes. References,
/// by far the most, stay [`Spot`]s.
#[derive(Clone, Copy)]
struct Ranged {
    spot: Spot,
    end: u32,
}

/// One file as read by its adapter, before it goes in the index.
#[derive(Default)]
struct Read {
    tags: Vec<Tag<String>>,
    specs: Vec<String>,
}

/// One file in the index: its number, the names it has places under (per role), its imports as written.
struct Entry {
    id: u32,
    names: Vec<(TagRole, u32)>,
    specs: Vec<String>,
}

#[derive(Default)]
struct Index {
    files: HashMap<String, Entry>,
    /// File number → path; empty for one gone. A file read again keeps its number.
    paths_of: Vec<String>,
    /// Names and kinds, each kept once.
    names: HashMap<Box<str>, u32>,
    kinds: Vec<String>,
    kind_ids: HashMap<String, u16>,
    /// By name, per role.
    defs: HashMap<u32, Vec<Ranged>>,
    refs: HashMap<u32, Vec<Spot>>,
    impls: HashMap<u32, Vec<Ranged>>,
    paths: Paths,
    /// File → the files its imports name, and back.
    imports: HashMap<String, HashSet<String>>,
    importers: HashMap<String, HashSet<String>>,
    listed: Option<Instant>,
    built: Option<Instant>,
}

impl Index {
    fn name_id(&mut self, name: &str) -> u32 {
        if let Some(&id) = self.names.get(name) { return id; }
        let id = self.names.len() as u32;
        self.names.insert(name.into(), id);
        id
    }

    fn kind_id(&mut self, kind: &str) -> u16 {
        if let Some(&id) = self.kind_ids.get(kind) { return id; }
        let id = self.kinds.len() as u16;
        self.kinds.push(kind.to_owned());
        self.kind_ids.insert(kind.to_owned(), id);
        id
    }

    fn put(&mut self, file: String, read: Read) {
        let id = self.files.get(&file).map(|e| e.id);
        self.take(&file);
        let id = id.unwrap_or_else(|| { self.paths_of.push(String::new()); self.paths_of.len() as u32 - 1 });
        self.paths_of[id as usize] = file.clone();
        let mut names = Vec::new();
        for tag in read.tags {
            let (name, kind) = (self.name_id(&tag.name), self.kind_id(&tag.kind));
            let spot = Spot { file: id, at: tag.at, kind };
            match tag.role {
                TagRole::Reference => self.refs.entry(name).or_default().push(spot),
                TagRole::Definition => self.defs.entry(name).or_default().push(Ranged { spot, end: tag.end }),
                TagRole::Implementation => self.impls.entry(name).or_default().push(Ranged { spot, end: tag.end }),
            }
            names.push((tag.role, name));
        }
        names.sort_unstable_by_key(|&(role, name)| (role as u8, name));
        names.dedup();
        self.files.insert(file, Entry { id, names, specs: read.specs });
    }

    fn take(&mut self, file: &str) {
        let Some(old) = self.files.remove(file) else { return };
        fn drop_file<T>(sites: &mut HashMap<u32, Vec<T>>, name: u32, file: impl Fn(&T) -> bool) {
            if let Some(list) = sites.get_mut(&name) {
                list.retain(|s| !file(s));
                if list.is_empty() { sites.remove(&name); }
            }
        }
        for (role, name) in old.names {
            match role {
                TagRole::Reference => drop_file(&mut self.refs, name, |s| s.file == old.id),
                TagRole::Definition => drop_file(&mut self.defs, name, |s| s.spot.file == old.id),
                TagRole::Implementation => drop_file(&mut self.impls, name, |s| s.spot.file == old.id),
            }
        }
        self.paths_of[old.id as usize].clear();
        for target in self.imports.remove(file).unwrap_or_default() {
            if let Some(from) = self.importers.get_mut(&target) { from.remove(file); }
        }
    }

    /// The places of `name` in `role`, as answers give them.
    fn find(&self, role: TagRole, name: &str) -> Vec<Site> {
        let Some(id) = self.names.get(name) else { return Vec::new() };
        let site = |s: &Spot, end: u32| Site { file: self.paths_of[s.file as usize].clone(), at: s.at, kind: self.kinds[s.kind as usize].clone(), end };
        let ranged = |sites: &HashMap<u32, Vec<Ranged>>| sites.get(id).into_iter().flatten().map(|r| site(&r.spot, r.end)).collect();
        match role {
            TagRole::Reference => self.refs.get(id).into_iter().flatten().map(|s| site(s, s.at.line)).collect(),
            TagRole::Definition => ranged(&self.defs),
            TagRole::Implementation => ranged(&self.impls),
        }
    }

    /// The files `file`'s imports name, by the adapter's index names and languages.
    fn link<S: CodeSyntax<Path, Text = String>>(&mut self, syntax: &S, file: &str) {
        for target in self.imports.remove(file).unwrap_or_default() {
            if let Some(from) = self.importers.get_mut(&target) { from.remove(file); }
        }
        let Some(entry) = self.files.get(file) else { return };
        let index_names: Vec<String> = syntax.index_names(Path::new(file)).into_iter().collect();
        let family = syntax.family(Path::new(file));
        let same = |other: &str| family.is_some() && syntax.family(Path::new(other)) == family;
        let targets: HashSet<String> = entry.specs.iter().flat_map(|spec| self.paths.resolve(file, spec, &index_names, &same)).collect();
        for target in &targets {
            self.importers.entry(target.clone()).or_default().insert(file.to_owned());
        }
        self.imports.insert(file.to_owned(), targets);
    }

    fn link_all<S: CodeSyntax<Path, Text = String>>(&mut self, syntax: &S) {
        self.paths = Paths::new(self.files.keys());
        self.imports.clear();
        self.importers.clear();
        let files: Vec<String> = self.files.keys().cloned().collect();
        for file in files { self.link(syntax, &file); }
    }

    /// The names `file` has places of on `line`, with their roles and places; None for a file not in the index.
    fn tags_on(&self, file: &str, line: u32) -> Option<Vec<(TagRole, String, Point)>> {
        let entry = self.files.get(file)?;
        let mut found = Vec::new();
        for &(role, name) in &entry.names {
            let on = |spot: &Spot| spot.file == entry.id && spot.at.line == line;
            let points: Vec<Point> = match role {
                TagRole::Reference => self.refs.get(&name).into_iter().flatten().filter(|s| on(s)).map(|s| s.at).collect(),
                TagRole::Definition => self.defs.get(&name).into_iter().flatten().filter(|r| on(&r.spot)).map(|r| r.spot.at).collect(),
                TagRole::Implementation => self.impls.get(&name).into_iter().flatten().filter(|r| on(&r.spot)).map(|r| r.spot.at).collect(),
            };
            found.extend(points.into_iter().map(|at| (role, name, at)));
        }
        // Names are kept by text: the few on the line are looked up in one pass.
        let wanted: HashSet<u32> = found.iter().map(|&(_, name, _)| name).collect();
        let texts: HashMap<u32, &str> = self.names.iter().filter(|(_, id)| wanted.contains(id)).map(|(text, &id)| (id, &**text)).collect();
        Some(found.into_iter().map(|(role, name, at)| (role, texts[&name].to_owned(), at)).collect())
    }

    /// What `file` defines and implements: kind, place and last line; None for a file not in the index.
    fn declared(&self, file: &str) -> Option<Vec<(String, Point, u32)>> {
        let entry = self.files.get(file)?;
        let mut found = Vec::new();
        for &(role, name) in &entry.names {
            let sites = match role {
                TagRole::Definition => self.defs.get(&name),
                TagRole::Implementation => self.impls.get(&name),
                TagRole::Reference => continue,
            };
            found.extend(sites.into_iter().flatten().filter(|r| r.spot.file == entry.id)
                .map(|r| (self.kinds[r.spot.kind as usize].clone(), r.spot.at, r.end)));
        }
        Some(found)
    }

    fn imports(&self, from: &str, to: &str) -> bool {
        self.imports.get(from).is_some_and(|targets| targets.contains(to))
    }
}

/// What the watch heard since the last question.
#[derive(Default)]
struct Heard {
    paths: HashSet<String>,
    rescan: bool,
}

struct Tree<G> {
    root: PathBuf,
    generation: u64,
    heard: Arc<Mutex<Heard>>,
    index: RwLock<Index>,
    /// One brings the index up to date at a time; the others read it after.
    update: Mutex<()>,
    watched: bool,
    _guard: Mutex<Option<G>>,
}

pub struct CodeNav<S, F, W: FileWatch<Path>> {
    syntax: Arc<S>,
    files: F,
    watch: W,
    trees: Mutex<Vec<Arc<Tree<W::Guard>>>>,
}

/// What a question found, before it is cut and given lines.
struct Ranked {
    name: String,
    hits: Vec<(Tier, Site)>,
    /// References left out for not being linked to the definitions or of another family.
    other: usize,
}

/// The items `keep` keeps, or all when it keeps none.
fn kept_else_all<T>(mut items: Vec<T>, keep: impl Fn(&T) -> bool) -> Vec<T> {
    if items.iter().any(&keep) { items.retain(keep); }
    items
}

impl<S, F, W> CodeNav<S, F, W>
where
    S: CodeSyntax<Path, Text = String> + Send + Sync + 'static,
    F: SourceFiles<Path, Text = String> + Sync,
    W: FileWatch<Path> + Sync,
    W::Guard: Send,
{
    pub fn new(syntax: Arc<S>, files: F, watch: W) -> Self {
        Self { syntax, files, watch, trees: Mutex::new(Vec::new()) }
    }

    /// The tree at `root`, watched from now on; one read with other adapters is dropped.
    fn tree(&self, root: &Path) -> Arc<Tree<W::Guard>> {
        let generation = self.syntax.generation();
        let mut trees = lock(&self.trees);
        trees.retain(|t| t.generation == generation);
        if let Some(at) = trees.iter().position(|t| t.root == root) {
            let tree = trees.remove(at);
            trees.push(tree.clone());
            return tree;
        }
        let heard = Arc::new(Mutex::new(Heard::default()));
        let guard = {
            let heard = heard.clone();
            self.watch.watch(root, WatchScope::Tree, move |path| {
                let mut heard = lock(&heard);
                match path {
                    Some(path) => { heard.paths.insert(path.to_string_lossy().replace('\\', "/")); }
                    None => heard.rescan = true,
                }
            }).ok()
        };
        let tree = Arc::new(Tree {
            root: root.to_owned(), generation, heard, index: RwLock::new(Index::default()), update: Mutex::new(()),
            watched: guard.is_some(), _guard: Mutex::new(guard),
        });
        trees.push(tree.clone());
        if trees.len() > TREES { trees.remove(0); }
        tree
    }

    /// One file read by its adapter; a file the adapter fails on, even by panicking, reads as empty.
    fn read(&self, root: &Path, file: &str) -> Option<Read> {
        let text = self.files.read(&root.join(file))?;
        let symbols = catch_unwind(AssertUnwindSafe(|| self.syntax.symbols(Path::new(file), &text))).ok().flatten();
        Some(symbols.map_or_else(Read::default, |s| Read { tags: s.tags.into_iter().collect(), specs: s.imports.into_iter().collect() }))
    }

    /// Files read side by side.
    fn read_all(&self, root: &Path, files: Vec<String>) -> Vec<(String, Read)> {
        let next = std::sync::atomic::AtomicUsize::new(0);
        let threads = std::thread::available_parallelism().map_or(4, |n| n.get()).clamp(1, 8);
        let done = Mutex::new(Vec::with_capacity(files.len()));
        std::thread::scope(|scope| {
            for _ in 0..threads {
                scope.spawn(|| loop {
                    let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                    let Some(file) = files.get(i) else { break };
                    if let Some(entry) = self.read(root, file) { lock(&done).push((file.clone(), entry)); }
                });
            }
        });
        done.into_inner().unwrap_or_else(PoisonError::into_inner)
    }

    fn listed(&self, root: &Path) -> Vec<String> {
        self.files.list(root).into_iter().filter(|f| self.syntax.navigable(Path::new(f))).collect()
    }

    /// Brings the tree's index up to date: all of it the first time, after that what was heard.
    fn refresh(&self, tree: &Tree<W::Guard>) {
        let _one = lock(&tree.update);
        let stale = tree.index.read().unwrap_or_else(PoisonError::into_inner).built
            .is_none_or(|built| !tree.watched && built.elapsed() > UNWATCHED);
        if stale {
            std::mem::take(&mut *lock(&tree.heard));
            let mut index = Index::default();
            for (file, entry) in self.read_all(&tree.root, self.listed(&tree.root)) { index.put(file, entry); }
            index.link_all(&*self.syntax);
            (index.listed, index.built) = (Some(Instant::now()), Some(Instant::now()));
            *tree.index.write().unwrap_or_else(PoisonError::into_inner) = index;
            return;
        }
        let heard = std::mem::take(&mut *lock(&tree.heard));
        if heard.paths.is_empty() && !heard.rescan { return; }
        let mut index = tree.index.write().unwrap_or_else(PoisonError::into_inner);
        let (mut changed, mut unknown, mut set_changed) = (Vec::new(), heard.rescan, false);
        for file in heard.paths {
            if index.files.contains_key(&file) { changed.push(file); }
            else if self.syntax.navigable(Path::new(&file)) { unknown = true; }
        }
        for (file, entry) in self.read_all(&tree.root, changed.clone()) { index.put(file, entry); }
        for file in &changed {
            if !tree.root.join(file).is_file() { index.take(file); set_changed = true; }
        }
        if unknown {
            if index.listed.is_some_and(|at| at.elapsed() >= RELIST) {
                let now: HashSet<String> = self.listed(&tree.root).into_iter().collect();
                let gone: Vec<String> = index.files.keys().filter(|f| !now.contains(*f)).cloned().collect();
                let new: Vec<String> = now.into_iter().filter(|f| !index.files.contains_key(f)).collect();
                set_changed |= !gone.is_empty() || !new.is_empty();
                for file in gone { index.take(&file); }
                for (file, entry) in self.read_all(&tree.root, new) { index.put(file, entry); }
                index.listed = Some(Instant::now());
            } else {
                lock(&tree.heard).rescan = true;
            }
        }
        if set_changed { index.link_all(&*self.syntax); }
        else { for file in &changed { index.link(&*self.syntax, file); } }
    }

    /// A file of the tree as the index names it: relative, with `/`.
    fn relative(root: &Path, file: &str) -> String {
        let path = Path::new(file);
        let rel = path.strip_prefix(root).unwrap_or(path).to_string_lossy().replace('\\', "/");
        rel.trim_start_matches("./").to_owned()
    }

    /// The tags on `line` of `file`: the index's, or for a file the tree does not list (one its ignore files leave
    /// out), its adapter's.
    fn tags_on(&self, root: &Path, index: &Index, file: &str, line: u32) -> Vec<(TagRole, String, Point)> {
        index.tags_on(file, line).unwrap_or_else(|| {
            let tags = self.read(root, file).map(|read| read.tags).unwrap_or_default();
            tags.into_iter().filter(|t| t.at.line == line).map(|t| (t.role, t.name, t.at)).collect()
        })
    }

    /// The name asked about, the file it is asked from and the place in it. At a place, a name the index has there:
    /// without a column the line's first definition, else its first implementation, else its first reference; with
    /// one, the name under it or just before it (a cursor at a name's end), and no other.
    fn subject(&self, root: &Path, index: &Index, ask: Ask) -> Result<(String, Option<String>, Option<Point>)> {
        match ask {
            Ask::Name { name, from } => Ok((name, from.map(|f| Self::relative(root, &f)), None)),
            Ask::At { file, line, column } => {
                let file = Self::relative(root, &file);
                if !root.join(&file).is_file() { return Err("NO_FILE"); }
                if !self.syntax.navigable(Path::new(&file)) { return Err("UNSUPPORTED"); }
                let tags = self.tags_on(root, index, &file, line);
                let rank = |role: TagRole| match role { TagRole::Definition => 0, TagRole::Implementation => 1, TagRole::Reference => 2 };
                let under = |column: u32| tags.iter().filter(|(_, name, at)| {
                    at.column <= column && column < at.column + name.encode_utf16().count() as u32
                }).min_by_key(|(role, ..)| rank(*role));
                let tag = match column {
                    None => tags.iter().min_by_key(|(role, _, at)| (rank(*role), at.column)),
                    Some(column) => under(column).or_else(|| column.checked_sub(1).and_then(under)),
                };
                let (_, name, at) = tag.ok_or("NO_SYMBOL")?;
                Ok((name.clone(), Some(file), Some(*at)))
            }
        }
    }

    /// Whether a file is of the family of the file asked from; every file is when none is.
    fn kin<'a>(&'a self, from: Option<&str>) -> impl Fn(&str) -> bool + 'a {
        let family = from.and_then(|f| self.syntax.family(Path::new(f)));
        move |file: &str| family.is_none() || self.syntax.family(Path::new(file)) == family
    }

    fn definitions(&self, root: &Path, index: &Index, name: &str, from: Option<&str>, at: Option<Point>) -> Vec<(Tier, Site)> {
        let mut hits = Vec::new();
        if let (Some(file), Some(at)) = (from, at) {
            let local = self.files.read(&root.join(file)).and_then(|text| {
                catch_unwind(AssertUnwindSafe(|| self.syntax.local_definition(Path::new(file), &text, at))).ok().flatten()
            });
            if let Some(point) = local { hits.push((Tier::Local, Site { file: file.to_owned(), at: point, kind: "local".into(), end: point.line })); }
        }
        for site in index.find(TagRole::Definition, name) {
            let tier = match from {
                Some(from) if site.file == from => Tier::File,
                Some(from) if index.imports(from, &site.file) => Tier::Imported,
                Some(from) if folder(from) == folder(&site.file) => Tier::Folder,
                _ => Tier::Workspace,
            };
            hits.push((tier, site));
        }
        // The asking file's own scopes and file are the answer when they have it: others of the name are noise.
        if hits.iter().any(|(t, _)| *t <= Tier::File) {
            hits.retain(|(t, _)| *t <= Tier::File);
            return hits;
        }
        // Else what it imports comes first, but an import read by its name may be the wrong file: the others of its
        // family stay after it.
        let kin = self.kin(from);
        kept_else_all(hits, |(t, s)| *t == Tier::Imported || kin(&s.file))
    }

    /// Sites of `role` for the name, the files that import a definition's file first, then the definitions' own
    /// files and the asking one, then the rest.
    fn users(&self, index: &Index, role: TagRole, name: &str, from: Option<&str>, defs: &[(Tier, Site)]) -> Vec<(Tier, Site)> {
        let def_files: HashSet<&str> = defs.iter().map(|(_, s)| s.file.as_str()).collect();
        index.find(role, name).into_iter().map(|site| {
            let tier = if def_files.iter().any(|d| index.imports(&site.file, d)) { Tier::Importer }
                else if def_files.contains(site.file.as_str()) || from == Some(site.file.as_str()) { Tier::File }
                else { Tier::Other };
            (tier, site)
        }).collect()
    }

    /// The references shown unless all are asked for: when some are in files linked to the definitions, only
    /// those; else those in the asking file's family; and when that family has none (a name used across a foreign
    /// function interface), all. How many are left out.
    fn screen(&self, hits: &mut Vec<(Tier, Site)>, from: Option<&str>) -> usize {
        let (before, kin) = (hits.len(), self.kin(from));
        if !hits.iter().any(|(_, s)| kin(&s.file)) { return 0; }
        if hits.iter().any(|(t, _)| *t < Tier::Other) { hits.retain(|(t, _)| *t < Tier::Other); }
        else { hits.retain(|(_, s)| kin(&s.file)); }
        before - hits.len()
    }

    fn ask(&self, root: &Path, ask: Ask, role: TagRole, limit: usize, all: bool) -> Result<Found> {
        if !root.is_dir() { return Err("NO_FOLDER"); }
        let tree = self.tree(root);
        self.refresh(&tree);
        let index = tree.index.read().unwrap_or_else(PoisonError::into_inner);
        let (name, from, at) = self.subject(root, &index, ask)?;
        let defs = self.definitions(root, &index, &name, from.as_deref(), at);
        let hits = match role {
            TagRole::Definition => defs,
            _ => self.users(&index, role, &name, from.as_deref(), &defs),
        };
        drop(index);
        let near = from.as_deref().or_else(|| hits.first().map(|(_, s)| s.file.as_str())).unwrap_or("").to_owned();
        let mut ranked = Ranked { name, hits, other: 0 };
        // In a tier, uses before the imports that bring the name in.
        ranked.hits.sort_by(|(ta, a), (tb, b)| (ta, a.kind == "import", std::cmp::Reverse(nearness(&near, &a.file)), &a.file, a.at)
            .cmp(&(tb, b.kind == "import", std::cmp::Reverse(nearness(&near, &b.file)), &b.file, b.at)));
        ranked.hits.dedup_by(|a, b| a.1.file == b.1.file && a.1.at == b.1.at);
        if role == TagRole::Reference && !all { ranked.other = self.screen(&mut ranked.hits, from.as_deref()); }
        Ok(answer::found(&self.files, root, ranked, limit, role != TagRole::Reference))
    }

    /// Where the name is defined, nearest scope first.
    pub fn definition(&self, root: &Path, ask: Ask, limit: usize) -> Result<Found> {
        self.ask(root, ask, TagRole::Definition, limit, true)
    }

    /// Where the name is used; unless `all`, only those [`CodeNav::screen`] keeps, the rest counted.
    pub fn references(&self, root: &Path, ask: Ask, limit: usize, all: bool) -> Result<Found> {
        self.ask(root, ask, TagRole::Reference, limit, all)
    }

    /// What `file` defines and implements, in its order, each with how many of the others hold it; the first `limit`.
    pub fn outline(&self, root: &Path, file: &str, limit: usize) -> Result<Outline> {
        if !root.is_dir() { return Err("NO_FOLDER"); }
        let file = Self::relative(root, file);
        if !root.join(&file).is_file() { return Err("NO_FILE"); }
        if !self.syntax.navigable(Path::new(&file)) { return Err("UNSUPPORTED"); }
        let tree = self.tree(root);
        self.refresh(&tree);
        let index = tree.index.read().unwrap_or_else(PoisonError::into_inner);
        let declared = index.declared(&file).unwrap_or_else(|| {
            let tags = self.read(root, &file).map(|read| read.tags).unwrap_or_default();
            tags.into_iter().filter(|t| t.role != TagRole::Reference).map(|t| (t.kind, t.at, t.end)).collect()
        });
        drop(index);
        Ok(answer::outline(&self.files, root, file, declared, limit))
    }

    /// What a place with no name under it could have meant: the names the index has on `line` (from 0) of `file`,
    /// in the line's order, as one line for an agent; None when it has none there.
    pub fn hint(&self, root: &Path, file: &str, line: u32) -> Option<String> {
        let file = Self::relative(root, file);
        let tree = self.tree(root);
        let index = tree.index.read().unwrap_or_else(PoisonError::into_inner);
        let mut tags = self.tags_on(root, &index, &file, line);
        tags.sort_by_key(|(_, _, at)| at.column);
        let mut names: Vec<String> = Vec::new();
        for (_, name, _) in tags { if !names.contains(&name) { names.push(name); } }
        (!names.is_empty()).then(|| format!("hint: names on line {}: {}", line + 1, names.join(", ")))
    }

    /// How big the tree's index is: files, then sites of definitions, references and implementations.
    pub fn sizes(&self, root: &Path) -> Option<[usize; 4]> {
        let trees = lock(&self.trees);
        let index = trees.iter().find(|t| t.root == root)?.index.read().unwrap_or_else(PoisonError::into_inner);
        fn count<T>(sites: &HashMap<u32, Vec<T>>) -> usize { sites.values().map(Vec::len).sum() }
        Some([index.files.len(), count(&index.defs), count(&index.refs), count(&index.impls)])
    }

    /// Where the name is implemented (`impl Trait for`, and what each language's tags mark so).
    pub fn implementations(&self, root: &Path, ask: Ask, limit: usize) -> Result<Found> {
        self.ask(root, ask, TagRole::Implementation, limit, true)
    }
}
