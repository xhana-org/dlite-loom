use super::{Deserialize, Path, PathBuf, Result, Serialize, fs};
use crate::folders::local;
use ignore::{WalkBuilder, WalkState};
use regex::{NoExpand, Regex, RegexBuilder};
use std::collections::HashMap;
use std::sync::{
    Arc, LazyLock, Mutex,
    atomic::{AtomicBool, AtomicUsize, Ordering},
};

static ACTIVE_SEARCHES: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

struct SearchSlot {
    id: Option<String>,
    cancel: Arc<AtomicBool>,
}

impl SearchSlot {
    fn register(id: Option<String>) -> Self {
        let cancel = Arc::new(AtomicBool::new(false));
        if let Some(ref key) = id {
            if let Ok(mut map) = ACTIVE_SEARCHES.lock() {
                if let Some(prev) = map.insert(key.clone(), Arc::clone(&cancel)) {
                    prev.store(true, Ordering::Relaxed);
                }
            }
        }
        Self { id, cancel }
    }
}

impl Drop for SearchSlot {
    fn drop(&mut self) {
        if let Some(ref key) = self.id {
            if let Ok(mut map) = ACTIVE_SEARCHES.lock() {
                if map.get(key).is_some_and(|cur| Arc::ptr_eq(cur, &self.cancel)) {
                    map.remove(key);
                }
            }
        }
    }
}

#[derive(Deserialize)]
pub struct CancelSearchArgs {
    pub id: String,
}

pub fn cancel_search(args: CancelSearchArgs) {
    if let Ok(map) = ACTIVE_SEARCHES.lock() {
        if let Some(flag) = map.get(&args.id) {
            flag.store(true, Ordering::Relaxed);
        }
    }
}

const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;
const BINARY_PROBE_BYTES: usize = 8192;
const MAX_FILES: usize = 200;
const MAX_MATCHES_PER_FILE: usize = 50;
const MAX_TOTAL_MATCHES: usize = 1000;
const PREFIX_CHARS: usize = 48;
const MATCH_CHARS: usize = 160;
const SUFFIX_CHARS: usize = 120;

fn default_true() -> bool {
    true
}

#[derive(Deserialize)]
pub struct SearchQuery {
    #[serde(default)]
    pub id: Option<String>,
    pub path: PathBuf,
    pub query: String,
    #[serde(default)]
    pub regex: bool,
    #[serde(default)]
    pub case_sensitive: bool,
    #[serde(default = "default_true")]
    pub respect_gitignore: bool,
}

#[derive(Serialize)]
pub struct SearchLineMatch {
    pub line: usize,
    pub col: usize,
    pub prefix: String,
    pub matched: String,
    pub suffix: String,
}

#[derive(Serialize)]
pub struct SearchFileMatch {
    pub path: PathBuf,
    pub rel: String,
    pub name: String,
    pub name_match: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub name_spans: Vec<[usize; 2]>,
    pub matches: Vec<SearchLineMatch>,
    pub more: bool,
}

#[derive(Serialize)]
pub struct SearchResult {
    pub files: Vec<SearchFileMatch>,
    pub total_matches: usize,
    pub truncated: bool,
    pub cancelled: bool,
}

#[derive(Deserialize)]
pub struct ReplaceArgs {
    pub path: PathBuf,
    #[serde(default)]
    pub files: Option<Vec<PathBuf>>,
    pub query: String,
    pub replacement: String,
    #[serde(default)]
    pub regex: bool,
    #[serde(default)]
    pub case_sensitive: bool,
    #[serde(default = "default_true")]
    pub respect_gitignore: bool,
}

#[derive(Serialize)]
pub struct ReplaceResult {
    pub files_changed: usize,
    pub replacements: usize,
}

fn build_regex(query: &str, is_regex: bool, case_sensitive: bool) -> Result<Regex> {
    let pattern = if is_regex {
        query.to_owned()
    } else {
        regex::escape(query)
    };
    RegexBuilder::new(&pattern)
        .case_insensitive(!case_sensitive)
        .size_limit(10 * 1024 * 1024)
        .build()
        .map_err(|_| "REGEX")
}

pub(crate) fn build_walker(root: &Path, respect_gitignore: bool) -> WalkBuilder {
    let threads = std::thread::available_parallelism()
        .map(|n| n.get().clamp(2, 8))
        .unwrap_or(4);
    let mut builder = WalkBuilder::new(root);
    builder
        .hidden(false)
        .git_ignore(respect_gitignore)
        .git_global(respect_gitignore)
        .git_exclude(respect_gitignore)
        .ignore(respect_gitignore)
        .parents(respect_gitignore)
        .require_git(false)
        .threads(threads)
        .filter_entry(|entry| entry.file_name() != ".git");
    builder
}

pub(crate) fn read_text_file(path: &Path) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > MAX_FILE_BYTES {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    let probe = &bytes[..bytes.len().min(BINARY_PROBE_BYTES)];
    if probe.contains(&0) {
        return None;
    }
    String::from_utf8(bytes).ok()
}

fn take_tail_chars(s: &str, max_chars: usize) -> (String, bool) {
    let count = s.chars().count();
    if count <= max_chars {
        return (s.to_owned(), false);
    }
    let skip = count - max_chars;
    let start = s.char_indices().nth(skip).map(|(i, _)| i).unwrap_or(0);
    (s[start..].to_owned(), true)
}

fn take_head_chars(s: &str, max_chars: usize) -> (String, bool) {
    match s.char_indices().nth(max_chars) {
        Some((end, _)) => (s[..end].to_owned(), true),
        None => (s.to_owned(), false),
    }
}

fn make_snippet(line_text: &str, m_start: usize, m_end: usize) -> (String, String, String) {
    let leading_ws = line_text.len() - line_text.trim_start().len();
    let vis_start = leading_ws.min(m_start);
    let raw_prefix = &line_text[vis_start..m_start];
    let raw_match = &line_text[m_start..m_end];
    let raw_suffix = &line_text[m_end..].trim_end();

    let (tail, p_cut) = take_tail_chars(raw_prefix, PREFIX_CHARS);
    let prefix = if p_cut { format!("…{tail}") } else { tail };

    let (m_head, m_cut) = take_head_chars(raw_match, MATCH_CHARS);
    let matched = if m_cut { format!("{m_head}…") } else { m_head };

    let (s_head, s_cut) = take_head_chars(raw_suffix, SUFFIX_CHARS);
    let suffix = if s_cut { format!("{s_head}…") } else { s_head };

    (prefix, matched, suffix)
}

fn search_text(text: &str, re: &Regex, cancel: &AtomicBool) -> (Vec<SearchLineMatch>, bool) {
    if cancel.load(Ordering::Relaxed) || !re.is_match(text) {
        return (Vec::new(), false);
    }
    let mut matches = Vec::new();
    let mut more = false;
    for (idx, raw_line) in text.lines().enumerate() {
        if (idx & 63) == 0 && cancel.load(Ordering::Relaxed) {
            return (matches, more);
        }
        let line_no = idx + 1;
        for m in re.find_iter(raw_line) {
            if matches.len() >= MAX_MATCHES_PER_FILE {
                more = true;
                return (matches, more);
            }
            let col = raw_line[..m.start()].chars().count() + 1;
            let (prefix, matched, suffix) = make_snippet(raw_line, m.start(), m.end());
            matches.push(SearchLineMatch {
                line: line_no,
                col,
                prefix,
                matched,
                suffix,
            });
        }
    }
    (matches, more)
}

fn name_match_spans(name: &str, re: &Regex) -> (bool, Vec<[usize; 2]>) {
    let mut matched = false;
    let mut spans = Vec::new();
    for m in re.find_iter(name) {
        matched = true;
        if m.start() < m.end() {
            let start = name[..m.start()].encode_utf16().count();
            let end = start + name[m.start()..m.end()].encode_utf16().count();
            spans.push([start, end]);
        }
    }
    (matched, spans)
}

fn rel_display(root: &Path, path: &Path) -> String {
    let rel = path.strip_prefix(root).unwrap_or(path);
    rel.to_string_lossy().replace('\\', "/")
}

pub fn search_in_dir(query: SearchQuery) -> Result<SearchResult> {
    if !local(&query.path) || !query.path.is_dir() {
        return Err("PATH");
    }
    let slot = SearchSlot::register(query.id);
    if query.query.is_empty() {
        return Ok(SearchResult {
            files: Vec::new(),
            total_matches: 0,
            truncated: false,
            cancelled: false,
        });
    }
    let re = build_regex(&query.query, query.regex, query.case_sensitive)?;
    let root = query.path;

    let results: Mutex<Vec<SearchFileMatch>> = Mutex::new(Vec::new());
    let name_file_count = AtomicUsize::new(0);
    let content_file_count = AtomicUsize::new(0);
    let match_count = AtomicUsize::new(0);
    let name_truncated = AtomicBool::new(false);
    let content_truncated = AtomicBool::new(false);
    let cancel = &slot.cancel;

    let walker = build_walker(&root, query.respect_gitignore).build_parallel();
    walker.run(|| {
        let re = &re;
        let root = &root;
        let results = &results;
        let name_file_count = &name_file_count;
        let content_file_count = &content_file_count;
        let match_count = &match_count;
        let name_truncated = &name_truncated;
        let content_truncated = &content_truncated;
        let cancel = cancel;

        Box::new(move |entry| {
            if cancel.load(Ordering::Relaxed) {
                return WalkState::Quit;
            }
            let content_done = content_truncated.load(Ordering::Relaxed);
            let name_done = name_truncated.load(Ordering::Relaxed);
            if content_done && name_done {
                return WalkState::Quit;
            }
            let Ok(entry) = entry else {
                return WalkState::Continue;
            };
            if !entry.file_type().is_some_and(|ft| ft.is_file()) {
                return WalkState::Continue;
            }
            let path = entry.path();
            let name = path
                .file_name()
                .unwrap_or(path.as_os_str())
                .to_string_lossy()
                .into_owned();

            let (mut name_match, mut name_spans) = if !name_done {
                name_match_spans(&name, re)
            } else {
                (false, Vec::new())
            };
            if name_match && name_file_count.fetch_add(1, Ordering::Relaxed) >= MAX_FILES {
                name_truncated.store(true, Ordering::Relaxed);
                name_match = false;
                name_spans.clear();
            }

            let mut matches = Vec::new();
            let mut file_more = false;
            if !content_done {
                if let Some(text) = read_text_file(path) {
                    if cancel.load(Ordering::Relaxed) {
                        return WalkState::Quit;
                    }
                    let (found, more) = search_text(&text, re, cancel);
                    if !found.is_empty() {
                        let prev_matches = match_count.fetch_add(found.len(), Ordering::Relaxed);
                        if prev_matches >= MAX_TOTAL_MATCHES {
                            content_truncated.store(true, Ordering::Relaxed);
                        } else if !name_match
                            && content_file_count.fetch_add(1, Ordering::Relaxed) >= MAX_FILES
                        {
                            content_truncated.store(true, Ordering::Relaxed);
                        } else {
                            matches = found;
                            file_more = more;
                        }
                    }
                }
            }

            if !name_match && matches.is_empty() {
                return WalkState::Continue;
            }

            let rel = rel_display(root, path);

            if let Ok(mut guard) = results.lock() {
                guard.push(SearchFileMatch {
                    path: path.to_path_buf(),
                    rel,
                    name,
                    name_match,
                    name_spans,
                    matches,
                    more: file_more,
                });
            }
            WalkState::Continue
        })
    });

    let mut files = results.into_inner().unwrap_or_default();
    files.sort_by_cached_key(|f| (!f.name_match, f.rel.to_lowercase()));
    let total_matches: usize = files.iter().map(|f| f.matches.len()).sum();

    Ok(SearchResult {
        files,
        total_matches,
        truncated: content_truncated.load(Ordering::Relaxed)
            || name_truncated.load(Ordering::Relaxed),
        cancelled: cancel.load(Ordering::Relaxed),
    })
}

fn replace_file(path: &Path, re: &Regex, replacement: &str, is_regex: bool) -> Result<usize> {
    let Some(text) = read_text_file(path) else {
        return Ok(0);
    };
    let count = re.find_iter(&text).count();
    if count == 0 {
        return Ok(0);
    }
    let replaced = if is_regex {
        re.replace_all(&text, replacement)
    } else {
        re.replace_all(&text, NoExpand(replacement))
    };
    if replaced.as_ref() != text.as_str() {
        fs::write(path, replaced.as_bytes()).map_err(|_| "WRITE")?;
    }
    Ok(count)
}

pub fn replace_in_dir(args: ReplaceArgs) -> Result<ReplaceResult> {
    if !local(&args.path) || !args.path.is_dir() {
        return Err("PATH");
    }
    if args.query.is_empty() {
        return Ok(ReplaceResult {
            files_changed: 0,
            replacements: 0,
        });
    }
    let re = build_regex(&args.query, args.regex, args.case_sensitive)?;
    let root = args.path;

    let targets: Vec<PathBuf> = if let Some(explicit) = args.files {
        let mut list = Vec::with_capacity(explicit.len());
        for p in explicit {
            if !local(&p) || !p.starts_with(&root) {
                return Err("PATH");
            }
            list.push(p);
        }
        list
    } else {
        let mut list = Vec::new();
        for entry in build_walker(&root, args.respect_gitignore).build().flatten() {
            if entry.file_type().is_some_and(|ft| ft.is_file()) {
                list.push(entry.into_path());
            }
        }
        list
    };

    let mut files_changed = 0usize;
    let mut replacements = 0usize;
    for file in targets {
        let n = replace_file(&file, &re, &args.replacement, args.regex)?;
        if n > 0 {
            files_changed += 1;
            replacements += n;
        }
    }

    Ok(ReplaceResult {
        files_changed,
        replacements,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_respects_gitignore_toggle_and_replaces() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_path_buf();
        fs::write(root.join(".gitignore"), "ignored.txt\n").unwrap();
        fs::write(root.join("keep.txt"), "hello world\nHello Again\n").unwrap();
        fs::write(root.join("ignored.txt"), "hello ignored\n").unwrap();

        let respected = search_in_dir(SearchQuery {
            id: None,
            path: root.clone(),
            query: "hello".into(),
            regex: false,
            case_sensitive: false,
            respect_gitignore: true,
        })
        .unwrap();
        assert_eq!(respected.files.len(), 1);
        assert_eq!(respected.files[0].name, "keep.txt");
        assert_eq!(respected.files[0].matches.len(), 2);

        let all = search_in_dir(SearchQuery {
            id: None,
            path: root.clone(),
            query: "hello".into(),
            regex: false,
            case_sensitive: false,
            respect_gitignore: false,
        })
        .unwrap();
        assert_eq!(all.files.len(), 2);

        let rep = replace_in_dir(ReplaceArgs {
            path: root.clone(),
            files: None,
            query: "hello".into(),
            replacement: "hi".into(),
            regex: false,
            case_sensitive: true,
            respect_gitignore: true,
        })
        .unwrap();
        assert_eq!(rep.files_changed, 1);
        assert_eq!(rep.replacements, 1);
        assert_eq!(fs::read_to_string(root.join("keep.txt")).unwrap(), "hi world\nHello Again\n");
        assert_eq!(fs::read_to_string(root.join("ignored.txt")).unwrap(), "hello ignored\n");
    }

    #[test]
    fn regex_search_and_capture_replace() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_path_buf();
        fs::write(root.join("a.ts"), "const foo_1 = 10;\nconst foo_2 = 20;\n").unwrap();

        let err = search_in_dir(SearchQuery {
            id: None,
            path: root.clone(),
            query: "[unclosed".into(),
            regex: true,
            case_sensitive: false,
            respect_gitignore: true,
        });
        assert_eq!(err.err(), Some("REGEX"));

        let rep = replace_in_dir(ReplaceArgs {
            path: root.clone(),
            files: Some(vec![root.join("a.ts")]),
            query: r"foo_(\d+)".into(),
            replacement: "bar_$1".into(),
            regex: true,
            case_sensitive: true,
            respect_gitignore: true,
        })
        .unwrap();
        assert_eq!(rep.files_changed, 1);
        assert_eq!(rep.replacements, 2);
        assert_eq!(
            fs::read_to_string(root.join("a.ts")).unwrap(),
            "const bar_1 = 10;\nconst bar_2 = 20;\n"
        );
    }

    #[test]
    fn filename_matches_appear_first_including_binary_and_unicode() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_path_buf();
        fs::create_dir_all(root.join("sub")).unwrap();
        fs::write(root.join("aaa_content.txt"), "contains target word\n").unwrap();
        fs::write(root.join("sub/target_both.txt"), "also has target inside\n").unwrap();
        fs::write(root.join("zzz_target.bin"), b"\0\x01\x02binary").unwrap();
        fs::write(root.join("한글_target.txt"), "no match inside\n").unwrap();

        let res = search_in_dir(SearchQuery {
            id: None,
            path: root.clone(),
            query: "target".into(),
            regex: false,
            case_sensitive: false,
            respect_gitignore: true,
        })
        .unwrap();

        let rels: Vec<&str> = res.files.iter().map(|f| f.rel.as_str()).collect();
        assert_eq!(
            rels,
            vec![
                "sub/target_both.txt",
                "zzz_target.bin",
                "한글_target.txt",
                "aaa_content.txt",
            ]
        );
        assert!(res.files[0].name_match);
        assert_eq!(res.files[0].name_spans, vec![[0, 6]]);
        assert_eq!(res.files[0].matches.len(), 1);

        assert!(res.files[1].name_match);
        assert_eq!(res.files[1].name_spans, vec![[4, 10]]);
        assert!(res.files[1].matches.is_empty());

        assert!(res.files[2].name_match);
        assert_eq!(res.files[2].name_spans, vec![[3, 9]]);
        assert!(res.files[2].matches.is_empty());

        assert!(!res.files[3].name_match);
        assert!(res.files[3].name_spans.is_empty());
        assert_eq!(res.files[3].matches.len(), 1);

        assert_eq!(res.total_matches, 2);
    }
}
