import { createEffect, createSignal, onSettled } from "solid-js";
import type { Turn } from "../../../services/agents";
import { CHAT_PAGE } from "../state/chatHistory";
import type { AgentChat } from "../state/useAgentChat";
import { estimatedTurnHeight, turnOffsets, turnRange } from "./turnRange";

/** Keep the reading position and measured heights with the tab, while only its visible history has DOM. */
export function createTurnWindow(
  chat: Pick<AgentChat, "active" | "turns" | "chatScrollSeq" | "older" | "trim">,
  consumeFold: () => boolean,
) {
  let feed!: HTMLElement, content!: HTMLElement, dock!: HTMLElement, clearance!: HTMLElement;
  const heights = new WeakMap<Turn, number>();
  const rows = new WeakMap<Element, Turn>();
  let turns: Turn[] = [], offsets = [0];
  let top = 0, height = window.innerHeight, pinned = true, restore = true;
  let before!: HTMLElement, after!: HTMLElement;
  const [visible, setVisible] = createSignal<Turn[]>([]);
  let range = turnRange(offsets, null, height);

  function update(reset = false) {
    const next = turnRange(offsets, pinned ? null : top, height, reset ? undefined : range);
    if (range.before !== next.before) before.style.height = next.before + "px";
    if (range.after !== next.after) after.style.height = next.after + "px";
    if (reset || restore || range.start !== next.start || range.end !== next.end) {
      const slice = turns.slice(next.start, next.end);
      setVisible(() => slice);
    }
    range = next;
  }

  createEffect(() => ({ active: chat.active(), next: chat.turns() }), ({ active, next }) => {
    const changed = turns !== next;
    const nextOffsets = changed ? turnOffsets(next, heights) : offsets;
    if (turns[0] && turns[0] !== next[0]) {
      const added = next.indexOf(turns[0]);
      const removed = next[0] ? turns.indexOf(next[0]) : -1;
      if (added > 0) top += nextOffsets[added]!;
      else if (removed < 0 || top < offsets[removed]!) pinned = true;
      else top = Math.max(0, top - offsets[removed]!);
      restore = true;
    }
    turns = next;
    offsets = nextOffsets;
    if (!active) {
      restore = true;
      setVisible(() => []);
      return;
    }
    update(changed);
  });

  function followEnd() {
    feed.scrollTop = feed.scrollHeight;
    top = feed.scrollTop;
  }

  function prefetch(scrollHeight: number) {
    if (turns.length && ((!pinned && top < 4 * height) || scrollHeight <= height)) void chat.older();
  }

  function scroll() {
    if (restore || !feed.clientHeight) return;
    // A programmatic scroll can arrive after the next streamed chunk has grown the feed.
    if (pinned && feed.scrollTop === top) return;
    top = feed.scrollTop;
    const scrollHeight = feed.scrollHeight;
    pinned = scrollHeight - top - feed.clientHeight < 120;
    update();
    prefetch(scrollHeight);
  }

  // Moving the scroll origin during touch momentum can stop a fling.
  function trimPast() {
    if (restore || !height) return;
    let drop = 0;
    while (drop + CHAT_PAGE <= range.start && offsets[drop + CHAT_PAGE]! <= top - 8 * height) drop += CHAT_PAGE;
    if (drop) chat.trim(drop);
  }

  createEffect(chat.chatScrollSeq, seq => {
    if (!seq) return;
    pinned = true;
    if (!feed.clientHeight) return;
    followEnd();
    update(true);
  });

  // Defer any DOM changes that resize observed ancestors to the next rendering step.
  let frame: number | undefined, dockHeight: number | undefined;
  let heightChanged = false;
  function schedule() {
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      if (dockHeight !== undefined) {
        clearance.style.height = dockHeight + "px";
        dockHeight = undefined;
      }
      update(heightChanged);
      heightChanged = false;
    });
  }

  const resize = new ResizeObserver(entries => {
    if (!feed.clientHeight) return;
    let changed = false, shift = 0;
    const previous = height;
    height = feed.clientHeight;
    for (const entry of entries) {
      const size = entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height;
      if (entry.target === dock) {
        dockHeight = size;
        schedule();
        continue;
      }
      const turn = rows.get(entry.target);
      if (!turn || !size || heights.get(turn) === size) continue;
      const old = heights.get(turn) ?? estimatedTurnHeight;
      if (!pinned && (entry.target as HTMLElement).offsetTop + old <= top + shift) shift += size - old;
      heights.set(turn, size);
      changed = true;
    }
    if (changed) offsets = turnOffsets(turns, heights);
    const folding = consumeFold();
    if (pinned && !folding) followEnd();
    else if (restore || shift) {
      top += shift;
      feed.scrollTop = top;
    }
    restore = false;
    heightChanged ||= height !== previous;
    if (changed || heightChanged) schedule();
    prefetch(feed.scrollHeight);
  });

  createEffect(chat.active, active => {
    if (!active) return;
    resize.observe(dock);
    resize.observe(feed);
    resize.observe(content);
    feed.addEventListener("scroll", scroll, { passive: true });
    feed.addEventListener("scrollend", trimPast);
    return () => {
      feed.removeEventListener("scroll", scroll);
      feed.removeEventListener("scrollend", trimPast);
      resize.unobserve(feed);
      resize.unobserve(content);
      resize.unobserve(dock);
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      dockHeight = undefined;
    };
  });
  onSettled(() => () => resize.disconnect());

  return {
    visible,
    feed: (el: HTMLElement) => { feed = el; },
    content: (el: HTMLElement) => { content = el; },
    dock: (el: HTMLElement) => { dock = el; },
    clearance: (el: HTMLElement) => { clearance = el; },
    before: (el: HTMLElement) => { before = el; },
    after: (el: HTMLElement) => { after = el; },
    observe(el: HTMLElement, turn: Turn) {
      rows.set(el, turn);
      resize.observe(el);
      return () => { resize.unobserve(el); rows.delete(el); };
    },
  };
}
