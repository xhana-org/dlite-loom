use super::{HunkView, LineView, Patch, Problem, Result, Workbench};
use loom_contract::{FileImage, FileWatch, Repository, WatchScope, WorktreeFiles};
use serde::Serialize;
use similar::{ChangeTag, TextDiff};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex, Weak,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const FILE: usize = 512 * 1024;
const CACHE: usize = 16 * 1024 * 1024;
const HISTORY: usize = 2 * 1024 * 1024;
const TTL: Duration = Duration::from_secs(90);
type Image = FileImage<String>;
type Shared = Arc<Mutex<Feed>>;

#[derive(Default)]
pub(super) struct Timelines(Mutex<HashMap<PathBuf, Weak<Mutex<Feed>>>>);

#[derive(Clone, Serialize)]
struct Entry {
    id: u64,
    time: u64,
    path: String,
    change: &'static str,
    patch: Option<Patch>,
    weight: usize,
}

#[derive(Default, Serialize)]
pub struct Page {
    ready: bool,
    gap: bool,
    initial: usize,
    entries: Vec<Entry>,
    after: u64,
    more: bool,
}

#[derive(Default)]
struct Feed {
    readers: HashMap<String, Instant>,
    entries: VecDeque<Entry>,
    bytes: usize,
    last: u64,
    initial: usize,
    ready: bool,
    gap: bool,
    error: Option<Problem>,
}

impl Feed {
    fn push(&mut self, mut entry: Entry) {
        self.last += 1;
        entry.id = self.last;
        self.bytes += entry.weight;
        self.entries.push_back(entry);
        while self.entries.len() > 120 || self.bytes > HISTORY {
            self.bytes -= self.entries.pop_front().unwrap().weight;
        }
    }

    fn page(&self, cursor: u64) -> Page {
        let first = self.last - self.entries.len() as u64;
        let start = cursor.clamp(first, self.last);
        let mut bytes = 0;
        let entries: Vec<_> = self
            .entries
            .range((start - first) as usize..)
            .take(16)
            .take_while(|e| {
                bytes += e.weight;
                bytes <= 256 * 1024
            })
            .cloned()
            .collect();
        let after = start + entries.len() as u64;
        Page {
            ready: self.ready,
            initial: self.initial,
            gap: self.gap || cursor != start,
            entries,
            after,
            more: after < self.last,
        }
    }
}

impl<R> Workbench<R>
where
    R: Repository<Path> + WorktreeFiles<Path, Text = String> + Clone + Send + 'static,
{
    pub fn timeline(&self, watch: impl FileWatch<Path> + Send + 'static, folder: &Path, client: &str, after: u64, close: bool) -> Result<Page> {
        if client.is_empty() || client.len() > 100 {
            return Err("GIT_FAILED".into());
        }
        let mut all = self.timelines.0.lock().unwrap();
        all.retain(|_, weak| weak.strong_count() > 0);
        let feed = match all.get(folder).and_then(Weak::upgrade) {
            Some(existing) => existing,
            None if close => return Ok(Page::default()),
            None => {
                if all.len() >= 8 {
                    return Err("GIT_WATCH_LIMIT".into());
                }
                let root = self.root(folder)?;
                let feed = Shared::default();
                feed.lock()
                    .unwrap()
                    .readers
                    .insert(client.to_owned(), Instant::now());
                let worker = feed.clone();
                let repo = self.repo.clone();
                std::thread::Builder::new()
                    .name("git-timeline".into())
                    .spawn(move || {
                        if let Err(e) = observe(repo, watch, &root, &worker) {
                            worker.lock().unwrap().error = Some(e);
                            // Keep the failure available until the next read.
                            while alive(&worker) {
                                std::thread::sleep(Duration::from_millis(500));
                            }
                        }
                    })
                    .map_err(|_| Problem::from("GIT_FAILED"))?;
                all.insert(folder.to_owned(), Arc::downgrade(&feed));
                feed
            }
        };
        let mut state = feed.lock().unwrap();
        if close {
            state.readers.remove(client);
            if state.readers.is_empty() {
                all.remove(folder);
            }
            return Ok(Page::default());
        }
        if let Some(error) = state.error.clone() {
            all.remove(folder);
            state.readers.clear();
            return Err(error);
        }
        if state.readers.len() >= 32 && !state.readers.contains_key(client) {
            return Err("GIT_WATCH_LIMIT".into());
        }
        let new = state
            .readers
            .insert(client.to_owned(), Instant::now())
            .is_none();
        let mut page = state.page(if new { state.last } else { after });
        page.gap |= new && after != 0;
        Ok(page)
    }
}

fn alive(feed: &Shared) -> bool {
    let mut f = feed.lock().unwrap();
    f.readers.retain(|_, t| t.elapsed() < TTL);
    !f.readers.is_empty()
}

#[derive(Default)]
struct Snapshots {
    files: HashMap<String, Image>,
    order: VecDeque<String>,
    bytes: usize,
}

fn size(image: &Image) -> usize {
    match image {
        Image::Text(s) => s.len(),
        _ => 0,
    }
}

impl Snapshots {
    fn put(&mut self, path: String, image: Image) -> bool {
        let mut retained = true;
        if let Some(old) = self.files.get(&path) {
            self.bytes -= size(old);
        } else {
            self.order.push_back(path.clone());
            self.bytes += path.len() * 2;
        }
        self.bytes += size(&image);
        self.files.insert(path.clone(), image);
        while self.files.len() > 4096 || self.bytes > CACHE {
            let oldest = self.order.pop_front().unwrap();
            if oldest == path {
                self.order.push_back(oldest);
                continue;
            }
            let old = self.files.remove(&oldest).unwrap();
            self.bytes -= size(&old) + 2 * oldest.len();
            retained = false;
        }
        retained
    }
}

fn observe<R: WorktreeFiles<Path, Text = String>>(
    repo: R,
    watch: impl FileWatch<Path>,
    root: &Path,
    feed: &Shared,
) -> Result<()> {
    let (tx, rx) = mpsc::sync_channel(1024);
    let overflow = Arc::new(AtomicBool::new(false));
    let lost = overflow.clone();
    let _watch = watch.watch(root, WatchScope::Tree, move |p| {
        if let Some(p) = p {
            if p.components().any(|part| part.as_os_str().eq_ignore_ascii_case(".git")) { return; }
            let Some(name) = p.to_str() else { return };
            if name.len() <= 4096 && tx.try_send(name.replace(std::path::MAIN_SEPARATOR, "/")).is_ok() {
                return;
            }
        }
        lost.store(true, Ordering::Relaxed);
    }).map_err(|_| Problem::from("GIT_FAILED"))?;
    let mut cache = Snapshots::default();
    let mut initial = 0;
    for p in repo.candidates(root, &[])? {
        if cache.files.contains_key(&p) {
            continue;
        }
        if initial >= 4096 || p.len() > 4096 || !alive(feed) {
            feed.lock().unwrap().gap = true;
            break;
        }
        initial += 1;
        let image = repo.image(root, &p, false, FILE).unwrap_or(Image::Omitted);
        if !cache.put(p, image) {
            feed.lock().unwrap().gap = true;
            break;
        }
    }
    {
        let mut f = feed.lock().unwrap();
        f.initial = initial;
        f.ready = true;
    }
    while alive(feed) {
        let mut paths = Vec::new();
        match rx.recv_timeout(Duration::from_millis(500)) {
            Ok(p) => {
                paths.push(p);
                std::thread::sleep(Duration::from_millis(100));
                paths.extend(rx.try_iter().take(255));
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => return Err("GIT_FAILED".into()),
            Err(_) => (),
        }
        let rescan = overflow.swap(false, Ordering::Relaxed);
        if rescan {
            feed.lock().unwrap().gap = true;
            paths.extend(repo.candidates(root, &[])?.into_iter().take(4096));
            paths.extend(cache.files.keys().cloned());
        }
        // Keep the last occurrence, so the last file saved appears at the bottom.
        let mut seen = HashSet::new();
        paths.reverse();
        paths.retain(|p| p.len() <= 4096 && seen.insert(p.clone()));
        paths.reverse();
        let mut paths = paths.as_slice();
        while !paths.is_empty() {
            if !alive(feed) {
                return Ok(());
            }
            let mut len = 0;
            let n = paths
                .iter()
                .take(64)
                .take_while(|p| {
                    len += p.len() + 3;
                    len < 12000
                })
                .count();
            let batch = &paths[..n];
            let allowed: HashSet<_> = repo.candidates(root, batch)?.into_iter().collect();
            for path in batch {
                if !allowed.contains(path) && !cache.files.contains_key(path) {
                    continue;
                }
                let Ok(now) = repo.image(root, path, false, FILE) else {
                    feed.lock().unwrap().gap = true;
                    continue;
                };
                if !allowed.contains(path) && now != Image::Missing {
                    continue;
                }
                let index;
                let old = match cache.files.get(path) {
                    Some(old) => old,
                    None => {
                        index = repo.image(root, path, true, FILE)?;
                        &index
                    }
                };
                if *old == now && now != Image::Omitted {
                    continue;
                }
                let entry = change(path, old, &now);
                if !cache.put(path.clone(), now) {
                    feed.lock().unwrap().gap = true;
                }
                feed.lock().unwrap().push(entry);
            }
            paths = &paths[n..];
        }
    }
    Ok(())
}

fn change(path: &str, old: &Image, new: &Image) -> Entry {
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    let change = match (old, new) {
        (Image::Missing, _) => "added",
        (_, Image::Missing) => "deleted",
        _ => "modified",
    };
    let mut weight = path.len() + 256;
    let patch = match (old, new) {
        (Image::Omitted, _) | (_, Image::Omitted) => None,
        _ => {
            let before = if let Image::Text(s) = old {
                s.as_str()
            } else {
                ""
            };
            let after = if let Image::Text(s) = new {
                s.as_str()
            } else {
                ""
            };
            Some(patch(before, after, &mut weight))
        }
    };
    Entry {
        id: 0,
        time,
        path: path.to_owned(),
        change,
        patch,
        weight,
    }
}

fn patch(before: &str, after: &str, weight: &mut usize) -> Patch {
    let diff = TextDiff::configure()
        .timeout(Duration::from_millis(60))
        .diff_lines(before, after);
    let mut patch = Patch {
        hunks: Vec::new(),
        truncated: false,
    };
    let mut count = 0;
    for group in diff.grouped_ops(2) {
        let first = &group[0];
        let mut h = HunkView {
            old_start: first.old_range().start as u32 + 1,
            new_start: first.new_range().start as u32 + 1,
            old_lines: 0,
            new_lines: 0,
            section: String::new(),
            lines: Vec::new(),
        };
        for line in group.iter().flat_map(|op| diff.iter_changes(op)) {
            let text = line.value().strip_suffix('\n').unwrap_or(line.value());
            if count >= 400 || *weight + text.len() + 128 > 64 * 1024 {
                patch.truncated = true;
                break;
            }
            count += 1;
            *weight += text.len() + 128;
            let old = line.old_index().map(|n| n as u32 + 1);
            let new = line.new_index().map(|n| n as u32 + 1);
            h.old_lines += old.is_some() as u32;
            h.new_lines += new.is_some() as u32;
            let kind = match line.tag() {
                ChangeTag::Equal => "context",
                ChangeTag::Delete => "removed",
                ChangeTag::Insert => "added",
            };
            h.lines.push(LineView {
                kind,
                text: text.to_owned(),
                old,
                new,
            });
        }
        if !h.lines.is_empty() {
            patch.hunks.push(h);
        }
        if patch.truncated {
            break;
        }
    }
    patch
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn history_paging_does_not_replay_old_entries() {
        let mut feed = Feed::default();
        for _ in 0..1000 {
            feed.push(change("a", &Image::Missing, &Image::Text("one".into())));
        }
        assert_eq!(feed.entries.len(), 120);
        let page = feed.page(0);
        assert!(page.gap && page.more);
        assert_eq!(page.entries[0].id, 881);
        assert_eq!(feed.page(page.after).entries[0].id, page.after + 1);
        assert!(feed.page(1000).entries.is_empty());
    }

    #[test]
    fn full_cache_accepts_new_files_and_bounds_large_patches() {
        let mut cache = Snapshots::default();
        for n in 0..48 {
            cache.put(n.to_string(), Image::Text("x".repeat(FILE)));
            assert!(cache.bytes <= CACHE);
        }
        assert!(!cache.files.contains_key("0"));
        assert!(cache.files.contains_key("47"));
        let entry = change("big", &Image::Missing, &Image::Text("line\n".repeat(5000)));
        assert!(entry.weight <= 65536);
        assert!(entry.patch.unwrap().truncated);
    }
}
