import { createSignal } from "solid-js";
import { loadBookmarks, onBookmarksChanged, saveBookmarks, type Bookmark, type Bookmarks } from "../../../services/bookmarks";
import { isFilesAddress, previewAddress } from "./previewAddress";
import { isDefaultSystemTitle, systemViewOf, type AddressableSystemViewKind } from "./systemViews";

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|ico|avif)$/i;

/** Built-in home screen addresses that are always present and cannot be removed. */
export function isBuiltinHomeAddress(address: string): boolean {
  const trimmed = address.trim();
  if (isFilesAddress(trimmed)) return true;
  const reserved = previewAddress(trimmed);
  if (reserved?.kind === "diff") return true;
  if (reserved?.kind === "plugin" && !reserved.name) return true;
  return false;
}

export type HomeItemKind = "files" | AddressableSystemViewKind | "plugin" | "web" | "image" | "file";

export function homeItemKind(address: string): HomeItemKind {
  const trimmed = address.trim();
  if (isFilesAddress(trimmed)) return "files";
  const reserved = previewAddress(trimmed);
  if (reserved) return reserved.kind;
  if (/^https?:\/\//i.test(trimmed)) return "web";
  if (IMAGE_EXT.test(trimmed)) return "image";
  return "file";
}

export const isImagePath = (path: string) => IMAGE_EXT.test(path.trim());

/** Localized display label for built-in addresses when no custom title was given. */
export function homeItemTitle(mark: Pick<Bookmark, "title" | "address">): string {
  const addr = mark.address.trim();
  const raw = mark.title.trim();
  if (isFilesAddress(addr) && (!raw || isFilesAddress(raw) || raw === "파일")) return "탐색기";
  const reserved = previewAddress(addr);
  const system = reserved ? systemViewOf(reserved.kind) : undefined;
  if (system && isDefaultSystemTitle(system, raw)) return system.title;
  if (reserved?.kind === "plugin" && !reserved.name && (!raw || /^plugin\/$/i.test(raw))) return "플러그인";
  return raw || addr;
}

const EMPTY: Bookmarks = { items: [], gridCols: 4, background: null };

const [state, setState] = createSignal<Bookmarks>(EMPTY);
let latest: Bookmarks = EMPTY;
let revision = 0;
let started = false;

async function reload() {
  try {
    const [next, saved] = await loadBookmarks();
    revision = next;
    latest = saved;
    setState(() => saved);
  } catch {}
}

/** The preview home screen state shared by every preview pane. */
export function homeState(): Bookmarks {
  if (!started) {
    started = true;
    void reload();
    void onBookmarksChanged(() => void reload());
  }
  return state();
}

export const isPinnedOnHome = (address: string) =>
  !!address.trim() && homeState().items.some(mark => mark.address === address.trim());

function nextFreeCell(occupied: ReadonlySet<string>, cols: number): { col: number; row: number } {
  for (let row = 0; row < 1000; row++) {
    for (let col = 0; col < cols; col++) {
      if (!occupied.has(`${col},${row}`)) return { col, row };
    }
  }
  return { col: 0, row: 0 };
}

function reflow(items: readonly Bookmark[], cols: number): Bookmark[] {
  const occupied = new Set<string>();
  return items.map(item => {
    const desiredCol = Math.min(item.col, cols - 1);
    const cell = occupied.has(`${desiredCol},${item.row}`)
      ? nextFreeCell(occupied, cols)
      : { col: desiredCol, row: item.row };
    occupied.add(`${cell.col},${cell.row}`);
    return cell.col === item.col && cell.row === item.row ? item : { ...item, ...cell };
  });
}

async function commit(next: Bookmarks) {
  latest = next;
  setState(() => next);
  try {
    revision = await saveBookmarks(next, revision);
  } catch {
    await reload();
  }
}

export function addHomeItem(entry: { title: string; address: string }) {
  const address = entry.address.trim();
  if (!address || latest.items.some(m => m.address === address)) return Promise.resolve();
  const cols = latest.gridCols || 4;
  const occupied = new Set(latest.items.map(i => `${i.col},${i.row}`));
  const { col, row } = nextFreeCell(occupied, cols);
  const next: Bookmark = { title: entry.title.trim() || address, address, col, row };
  return commit({ ...latest, items: [...latest.items, next] });
}

export function removeHomeItem(address: string) {
  if (isBuiltinHomeAddress(address)) return Promise.resolve();
  return commit({ ...latest, items: latest.items.filter(m => m.address !== address) });
}

export function toggleHomeItem(entry: { title: string; address: string }) {
  const address = entry.address.trim();
  if (!address) return Promise.resolve();
  return latest.items.some(m => m.address === address) ? removeHomeItem(address) : addHomeItem(entry);
}

/** Moves `address` to `(col, row)`, swapping with any existing occupant. */
export function moveHomeItem(address: string, col: number, row: number) {
  const cols = latest.gridCols || 4;
  const targetCol = Math.max(0, Math.min(cols - 1, col));
  const targetRow = Math.max(0, row);
  const moving = latest.items.find(m => m.address === address);
  if (!moving || (moving.col === targetCol && moving.row === targetRow)) return Promise.resolve();
  const items = latest.items.map(m =>
    m.address === address ? { ...m, col: targetCol, row: targetRow }
      : m.col === targetCol && m.row === targetRow ? { ...m, col: moving.col, row: moving.row }
      : m,
  );
  return commit({ ...latest, items });
}

export function renameHomeItem(address: string, title: string) {
  const trimmed = title.trim();
  if (!trimmed) return Promise.resolve();
  return commit({ ...latest, items: latest.items.map(m => m.address === address ? { ...m, title: trimmed } : m) });
}

export function setHomeGridCols(gridCols: number) {
  const clamped = Math.max(3, Math.min(6, Math.round(gridCols)));
  if (latest.gridCols === clamped) return Promise.resolve();
  return commit({ ...latest, gridCols: clamped, items: reflow(latest.items, clamped) });
}

export function setHomeBackground(path: string | null) {
  const next = path?.trim() || null;
  if (latest.background === next) return Promise.resolve();
  return commit({ ...latest, background: next });
}
