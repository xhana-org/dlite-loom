import { createSignal } from "solid-js";
import { loadBookmarks, onBookmarksChanged, saveBookmarks, type Bookmark, type Bookmarks } from "../../../services/bookmarks";

/** Which list an address belongs to. */
export const bookmarkKind = (address: string): keyof Bookmarks => /^https?:\/\//i.test(address) ? "web" : "local";

const [marks, setMarks] = createSignal<Bookmarks>({ web: [], local: [] });
let revision = 0;
let started = false;

async function reload() {
  try {
    const [next, saved] = await loadBookmarks();
    revision = next;
    setMarks(() => saved);
  } catch {}
}

/** The bookmarks every preview pane shares, read on first use and again whenever they change. */
export function bookmarks() {
  if (!started) {
    started = true;
    void reload();
    void onBookmarksChanged(() => void reload());
  }
  return marks();
}

export const isBookmarked = (address: string) =>
  !!address && bookmarks()[bookmarkKind(address)].some(mark => mark.address === address);

/** Shows `next` at once and saves it; a stale or failed save reads the lists again. */
async function commit(next: Bookmarks) {
  setMarks(() => next);
  try {
    revision = await saveBookmarks(next, revision);
  } catch {
    await reload();
  }
}

/** Adds the mark to its list, or takes its address out when it is there. */
export function toggleBookmark(mark: Bookmark) {
  const kind = bookmarkKind(mark.address);
  const current = marks();
  const list = current[kind];
  return commit({ ...current, [kind]: list.some(m => m.address === mark.address)
    ? list.filter(m => m.address !== mark.address) : [...list, mark] });
}

export function removeBookmark(kind: keyof Bookmarks, address: string) {
  const current = marks();
  return commit({ ...current, [kind]: current[kind].filter(m => m.address !== address) });
}
