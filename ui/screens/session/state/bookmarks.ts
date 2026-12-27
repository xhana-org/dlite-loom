import { createSignal } from "solid-js";
import { loadBookmarks, onBookmarksChanged, saveBookmarks, type Bookmark, type Bookmarks } from "../../../services/bookmarks";

export const DEFAULT_FILES_ADDRESS = "files";
export const GRID_COL_OPTIONS = [3, 4, 5, 6] as const;

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|ico|avif)$/i;

export type LauncherCategory = "files" | "diff" | "plugin" | "web" | "image" | "file";

export function launcherCategory(address: string): LauncherCategory {
  const trimmed = address.trim();
  if (/^files$/i.test(trimmed)) return "files";
  if (/^diff$/i.test(trimmed)) return "diff";
  if (/^plugin\//i.test(trimmed)) return "plugin";
  if (/^https?:\/\//i.test(trimmed)) return "web";
  if (IMAGE_EXT.test(trimmed)) return "image";
  return "file";
}

export function isImagePath(path: string): boolean {
  return IMAGE_EXT.test(path.trim());
}

/** Localized display label for built-in addresses when no custom title was given. */
export function displayTitle(mark: Pick<Bookmark, "title" | "address">): string {
  const addr = mark.address.trim();
  const raw = mark.title.trim();
  if (/^files$/i.test(addr) && (!raw || /^files$/i.test(raw))) return "파일";
  if (/^diff$/i.test(addr) && (!raw || /^diff$/i.test(raw))) return "변경 내역";
  if (/^plugin\/$/i.test(addr) && (!raw || /^plugin\/$/i.test(raw))) return "플러그인";
  return raw || addr;
}

const EMPTY: Bookmarks = { items: [], gridCols: 4, background: null, initialized: false };

const [marks, setMarks] = createSignal<Bookmarks>(EMPTY);
let latest: Bookmarks = EMPTY;
let revision = 0;
let started = false;

async function reload() {
  try {
    const [next, saved] = await loadBookmarks();
    revision = next;
    latest = saved;
    setMarks(() => saved);
  } catch {}
}

/** The launcher bookmarks every preview pane shares, read on first use and again whenever they change. */
export function bookmarks(): Bookmarks {
  if (!started) {
    started = true;
    void reload();
    void onBookmarksChanged(() => void reload());
  }
  return marks();
}

export const isBookmarked = (address: string) =>
  !!address.trim() && bookmarks().items.some(mark => mark.address === address.trim());

/** Finds the first unoccupied `(col, row)` slot in `cols`. */
function nextFreeCell(items: readonly Bookmark[], cols: number): { col: number; row: number } {
  const occupied = new Set(items.map(i => `${i.col},${i.row}`));
  for (let row = 0; row < 1000; row++) {
    for (let col = 0; col < cols; col++) {
      if (!occupied.has(`${col},${row}`)) return { col, row };
    }
  }
  return { col: 0, row: 0 };
}

/** Resolves cell collisions after changing column count. */
function reflow(items: readonly Bookmark[], cols: number): Bookmark[] {
  const occupied = new Set<string>();
  return items.map(item => {
    const desiredCol = Math.min(item.col, cols - 1);
    const key = `${desiredCol},${item.row}`;
    if (!occupied.has(key)) {
      occupied.add(key);
      return desiredCol === item.col ? item : { ...item, col: desiredCol };
    }
    const free = nextFreeCell([...occupied].map(k => {
      const [c, r] = k.split(",");
      return { title: "", address: "", col: Number(c), row: Number(r) };
    }), cols);
    occupied.add(`${free.col},${free.row}`);
    return { ...item, col: free.col, row: free.row };
  });
}

/** Shows `next` at once and saves it; a stale or failed save reads the state again. */
async function commit(next: Bookmarks) {
  latest = next;
  setMarks(() => next);
  try {
    revision = await saveBookmarks(next, revision);
  } catch {
    await reload();
  }
}

/** Adds an item at `cell` (or the next free cell). Updates nothing if the address is already pinned. */
export function addBookmark(entry: { title: string; address: string }, cell?: { col: number; row: number }) {
  const address = entry.address.trim();
  if (!address) return Promise.resolve();
  const current = latest;
  if (current.items.some(m => m.address === address)) return Promise.resolve();
  const cols = current.gridCols || 4;
  const target = cell && !current.items.some(m => m.col === cell.col && m.row === cell.row)
    ? { col: Math.max(0, Math.min(cols - 1, cell.col)), row: Math.max(0, cell.row) }
    : nextFreeCell(current.items, cols);
  const next: Bookmark = { title: entry.title.trim() || address, address, col: target.col, row: target.row };
  return commit({ ...current, initialized: true, items: [...current.items, next] });
}

/** Adds the mark, or takes its address out when it is already pinned. */
export function toggleBookmark(entry: { title: string; address: string }) {
  const address = entry.address.trim();
  if (!address) return Promise.resolve();
  if (latest.items.some(m => m.address === address)) return removeBookmark(address);
  return addBookmark(entry);
}

export function removeBookmark(address: string) {
  const current = latest;
  return commit({ ...current, initialized: true, items: current.items.filter(m => m.address !== address) });
}

/** Moves `address` to `(col, row)`. If another item occupies `(col, row)`, swaps their cells. */
export function moveBookmark(address: string, col: number, row: number) {
  const current = latest;
  const cols = current.gridCols || 4;
  const targetCol = Math.max(0, Math.min(cols - 1, col));
  const targetRow = Math.max(0, row);
  const moving = current.items.find(m => m.address === address);
  if (!moving || (moving.col === targetCol && moving.row === targetRow)) return Promise.resolve();
  const items = current.items.map(m => {
    if (m.address === address) return { ...m, col: targetCol, row: targetRow };
    if (m.col === targetCol && m.row === targetRow) return { ...m, col: moving.col, row: moving.row };
    return m;
  });
  return commit({ ...current, initialized: true, items });
}

export function renameBookmark(address: string, title: string) {
  const trimmed = title.trim();
  if (!trimmed) return Promise.resolve();
  const current = latest;
  const items = current.items.map(m => m.address === address ? { ...m, title: trimmed } : m);
  return commit({ ...current, initialized: true, items });
}

export function setGridCols(gridCols: number) {
  const current = latest;
  const clamped = Math.max(3, Math.min(6, Math.round(gridCols)));
  if (current.gridCols === clamped) return Promise.resolve();
  return commit({ ...current, initialized: true, gridCols: clamped, items: reflow(current.items, clamped) });
}

export function setBackground(path: string | null) {
  const current = latest;
  const next = path?.trim() || null;
  if (current.background === next) return Promise.resolve();
  return commit({ ...current, initialized: true, background: next });
}
