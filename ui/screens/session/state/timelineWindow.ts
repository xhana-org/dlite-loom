import type { TimelineEntry } from "../../../services/git";

/** How many of the newest changes show their lines without a click. */
const OPEN = 20;

/** The rows open by themselves: among the newest ones, each file's last change. */
export function openRows<T extends Pick<TimelineEntry, "path">>(rows: T[]): Set<T> {
  const paths = new Set<string>(), open = new Set<T>();
  for (const row of rows.slice(-OPEN).reverse()) {
    if (paths.has(row.path)) continue;
    paths.add(row.path);
    open.add(row);
  }
  return open;
}

/** Retain one immutable reading window while new pages advance the live tail. */
export class TimelineWindow {
  live: TimelineEntry[] = [];
  held: TimelineEntry[] | null = null;
  top = 0;
  private weight = 0;

  append(entries: TimelineEntry[]) {
    const rows = this.live.concat(entries);
    for (const row of entries) this.weight += row.weight;
    let first = 0;
    while (rows.length - first > 80 || this.weight > 384 * 1024) this.weight -= rows[first++]!.weight;
    this.live = first ? rows.slice(first) : rows;
  }

  scroll(view: Pick<HTMLElement, "clientHeight" | "scrollHeight" | "scrollTop">, shown: TimelineEntry[]) {
    if (!view.clientHeight) return;
    this.top = view.scrollTop;
    if (view.scrollHeight - this.top - view.clientHeight <= 3) this.held = null;
    else this.held ??= shown;
  }

  follow(view: Pick<HTMLElement, "clientHeight" | "scrollHeight" | "scrollTop">) {
    if (!this.held && view.clientHeight) view.scrollTop = view.scrollHeight;
  }
}
