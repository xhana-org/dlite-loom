import { createEffect, createMemo, createSignal, onSettled } from "solid-js";
import type { Turn } from "../../../services/agents";
import type { AgentChat } from "../state/useAgentChat";
import { estimatedTurnHeight, turnOffsets, turnRange } from "./turnRange";

/** Keep the reading position and measured heights with the tab, while only its visible history has DOM. */
export function createTurnWindow(
  chat: Pick<AgentChat, "active" | "turns" | "chatScrollSeq">,
  consumeFold: () => boolean,
) {
  let feed!: HTMLElement, content!: HTMLElement, dock!: HTMLElement, clearance!: HTMLElement;
  const heights = new WeakMap<Turn, number>();
  const rows = new WeakMap<Element, Turn>();
  let turns: Turn[] = [], offsets = [0];
  let top = 0, height = window.innerHeight, pinned = true, restore = true;
  let before!: HTMLElement, after!: HTMLElement;
  const [range, setRange] = createSignal(turnRange(offsets, null, height));
  createEffect(range, next => {
    before.style.height = next.before + "px";
    after.style.height = next.after + "px";
  });
  const visible = createMemo(() => {
    const { start, end } = range();
    return chat.active() ? chat.turns().slice(start, end) : [];
  }, { name: "ChatView.visibleTurns" });

  function update() {
    const next = turnRange(offsets, pinned ? null : top, height);
    setRange(old => old.start === next.start && old.end === next.end &&
      old.before === next.before && old.after === next.after ? old : next);
  }

  createEffect(() => chat.active() ? chat.turns() : null, next => {
    if (!next) { restore = true; return; }
    if (turns[0] && turns[0] !== next[0]) {
      const removed = next[0] ? turns.indexOf(next[0]) : -1;
      if (removed < 0) pinned = true;
      else top = Math.max(0, top - offsets[removed]!);
      restore = true;
    }
    turns = next;
    offsets = turnOffsets(turns, heights);
    update();
  });

  function scroll() {
    if (restore || !feed.clientHeight) return;
    top = feed.scrollTop;
    pinned = feed.scrollHeight - top - feed.clientHeight < 120;
    update();
  }

  createEffect(chat.chatScrollSeq, seq => {
    if (!seq) return;
    pinned = true;
    update();
    feed.scrollTop = feed.scrollHeight;
  });

  const resize = new ResizeObserver(entries => {
    if (!feed.clientHeight) return;
    let changed = false, shift = 0;
    const previous = height;
    height = feed.clientHeight;
    for (const entry of entries) {
      const turn = rows.get(entry.target);
      const size = entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height;
      if (!turn || !size || heights.get(turn) === size) continue;
      const old = heights.get(turn) ?? estimatedTurnHeight;
      if (!pinned && (entry.target as HTMLElement).offsetTop + old <= top + shift) shift += size - old;
      heights.set(turn, size);
      changed = true;
    }
    if (changed) offsets = turnOffsets(turns, heights);
    const folding = consumeFold();
    if (pinned && !folding) feed.scrollTop = feed.scrollHeight;
    else if (restore || shift) {
      top += shift;
      feed.scrollTop = top;
    }
    restore = false;
    if (changed || height !== previous) update();
  });

  createEffect(chat.active, active => {
    if (!active) return;
    // Only the trailing spacer changes when the overlay grows. Content resize drives end tracking.
    const dockSize = new ResizeObserver(([entry]) => {
      const size = entry?.borderBoxSize[0]?.blockSize ?? 0;
      clearance.style.height = size + "px";
    });
    dockSize.observe(dock);
    resize.observe(feed);
    resize.observe(content);
    feed.addEventListener("scroll", scroll, { passive: true });
    return () => {
      feed.removeEventListener("scroll", scroll);
      resize.unobserve(feed);
      resize.unobserve(content);
      dockSize.disconnect();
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
