import type { TimelineEntry } from "../../../services/git";

/** Retain one immutable reading window while new pages advance the live tail. */
export class TimelineWindow {
  live: TimelineEntry[] = [];
  held: TimelineEntry[] | null = null;
  top = 0;
  trimmed = false;
  private weight = 0;

  append(entries: TimelineEntry[]) {
    const rows = this.live.concat(entries);
    for (const row of entries) this.weight += row.weight;
    let first = 0;
    while (rows.length - first > 80 || this.weight > 384 * 1024) this.weight -= rows[first++]!.weight;
    this.trimmed ||= first > 0;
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
