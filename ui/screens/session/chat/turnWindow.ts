import { createEffect, createSignal, onSettled } from "solid-js";
import type { Turn } from "../../../services/agents";
import { CHAT_PAGE } from "../state/chatHistory";
import type { AgentChat } from "../state/useAgentChat";
import { selectingText } from "../../../shared/interactions/textSelection";
import { estimatedTurnHeight, keepTurns, nextPinned, turnOffsets, turnRange } from "./turnRange";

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
  let touching = false, touchY = 0;
  let before!: HTMLElement, after!: HTMLElement;
  const [visible, setVisible] = createSignal<Turn[]>([]);
  let range = turnRange(offsets, null, height);

  /** The turns the selection starts and ends in: one taken out of the page would take its end of the selection along. */
  function selected() {
    const selection = document.getSelection();
    if (!selection || selection.isCollapsed) return [];
    return [selection.anchorNode, selection.focusNode].flatMap(node => {
      const row = feed.contains(node) ? (node instanceof Element ? node : node!.parentElement)?.closest("[data-turn-key]") : null;
      const turn = row && rows.get(row), at = turn ? turns.indexOf(turn) : -1;
      return at < 0 ? [] : [at];
    });
  }
  let holds = false;

  function update(reset = false) {
    let next = turnRange(offsets, pinned ? null : top, height, reset ? undefined : range);
    const held = selected();
    holds = held.length > 0;
    if (holds) next = keepTurns(offsets, next, Math.min(...held), Math.max(...held));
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
    const nextTop = feed.scrollTop;
    const scrollHeight = feed.scrollHeight;
    // A programmatic scroll can arrive after the next streamed chunk has grown the feed.
    if (pinned && nextTop === top) return;
    pinned = nextPinned(pinned, top, nextTop, scrollHeight, feed.clientHeight);
    top = nextTop;
    update();
    prefetch(scrollHeight);
  }

  function onWheel(e: WheelEvent) {
    if (e.deltaY < 0) pinned = false;
  }

  function onTouchStart(e: TouchEvent) {
    touching = true;
    touchY = e.touches[0]?.clientY ?? 0;
  }

  function onTouchMove(e: TouchEvent) {
    const y = e.touches[0]?.clientY;
    if (y === undefined) return;
    if (y > touchY + 2) pinned = false;
    touchY = y;
  }

  function onTouchEnd(e: TouchEvent) {
    if (e.touches.length === 0) touching = false;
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
  function schedule() {
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      if (dockHeight !== undefined) {
        clearance.style.height = dockHeight + "px";
        feed.style.setProperty("--dock-height", dockHeight + "px");
        dockHeight = undefined;
      }
      update();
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
    // New text does not move the page under a finger that scrolls or selects.
    if (pinned && !touching && !folding && !(selectingText() && selected().length)) followEnd();
    else if (restore || shift) {
      top += shift;
      feed.scrollTop = top;
    }
    restore = false;
    if (changed || height !== previous) schedule();
    prefetch(feed.scrollHeight);
  });

  createEffect(chat.active, active => {
    if (!active) return;
    resize.observe(dock);
    resize.observe(feed);
    resize.observe(content);
    feed.addEventListener("scroll", scroll, { passive: true });
    feed.addEventListener("scrollend", trimPast);
    feed.addEventListener("wheel", onWheel, { passive: true });
    feed.addEventListener("touchstart", onTouchStart, { passive: true });
    feed.addEventListener("touchmove", onTouchMove, { passive: true });
    feed.addEventListener("touchend", onTouchEnd, { passive: true });
    feed.addEventListener("touchcancel", onTouchEnd, { passive: true });
    // The turns kept for a selection go once it does.
    const released = () => { if (holds && feed.clientHeight && !selected().length) update(true); };
    document.addEventListener("selectionchange", released);
    return () => {
      document.removeEventListener("selectionchange", released);
      feed.removeEventListener("scroll", scroll);
      feed.removeEventListener("scrollend", trimPast);
      feed.removeEventListener("wheel", onWheel);
      feed.removeEventListener("touchstart", onTouchStart);
      feed.removeEventListener("touchmove", onTouchMove);
      feed.removeEventListener("touchend", onTouchEnd);
      feed.removeEventListener("touchcancel", onTouchEnd);
      touching = false;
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
