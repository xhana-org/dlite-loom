import { createEffect, createSignal, onSettled } from "solid-js";
import type { Turn } from "../../../services/agents";
import { CHAT_PAGE } from "../state/chatHistory";
import type { AgentChat } from "../state/useAgentChat";
import { byUser } from "../labels";
import { selectingText } from "../../../shared/interactions/textSelection";
import { shouldReduceMotion } from "../../../shared/state/settings";
import {
  estimatedTurnHeight,
  keepTurns,
  nextPinned,
  raisedClearanceRoom,
  raisedScrollTop,
  turnOffsets,
  turnRange,
} from "./turnRange";

const RAISE_DURATION_MS = 380;

/** Keep the reading position and measured heights with the tab, while only its visible history has DOM. */
export function createTurnWindow(
  chat: Pick<AgentChat, "active" | "turns" | "live" | "sentPrompt" | "older" | "trim">,
  consumeFold: () => boolean,
) {
  let feed!: HTMLElement, content!: HTMLElement, dock!: HTMLElement, clearance!: HTMLElement;
  const heights = new WeakMap<Turn, number>();
  const rows = new WeakMap<Element, Turn>();
  let turns: Turn[] = [], offsets = [0];
  let top = 0, height = window.innerHeight, pinned = true, restore = true;
  let touching = false, touchY = 0;
  // A sent prompt is raised to 82% viewport height once, as its turn shows. It is held there until the user scrolls.
  let sent: { after: number } | null = null, raised: number | null = null, held = false;
  let animateRaise = false;
  let raiseAnim: number | undefined, raiseFrom = 0, raiseStarted = 0;
  let dockSize = 0, liveSize: { id: number; height: number } | undefined;
  const liveRows = new WeakMap<Element, () => number>();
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
    // A finished turn starts at the height it had while live, so the page does not move under a reader.
    const last = next.at(-1);
    if (changed && last && !heights.has(last) && liveSize?.id === last.id) heights.set(last, liveSize.height);
    const nextOffsets = changed ? turnOffsets(next, heights) : offsets;
    if (turns[0] && turns[0] !== next[0]) {
      const added = next.indexOf(turns[0]);
      const removed = next[0] ? turns.indexOf(next[0]) : -1;
      if (added > 0) top += nextOffsets[added]!;
      else if (removed < 0 || top < offsets[removed]!) pinned = true;
      else top = Math.max(0, top - offsets[removed]!);
      restore = true;
    }
    // The live turn leaves before its finished one is in: the page shrinks in between and loses its place.
    if (changed) restore = true;
    turns = next;
    offsets = nextOffsets;
    if (!active) {
      restore = true;
      setVisible(() => []);
      return;
    }
    // Back on a tab, what is around the reading position is found anew: its first range was made before any height was known.
    update(restore);
  });

  /** Where the raised prompt's turn starts; 0 with none on the page. */
  function raisedTop() {
    if (raised === null) return 0;
    return feed.querySelector<HTMLElement>(`[data-turn-key="live-${raised}"], [data-turn-key="turn-${raised}"]`)?.offsetTop ?? 0;
  }

  /** Target scrollTop that places the raised prompt at 82% viewport height, or 0 when nothing above can be pushed. */
  function raisedTarget() {
    const start = raisedTop();
    return start ? raisedScrollTop(start, feed.clientHeight) : 0;
  }

  function cancelRaiseAnimation() {
    if (raiseAnim !== undefined) {
      cancelAnimationFrame(raiseAnim);
      raiseAnim = undefined;
    }
  }

  function scrollTo(y: number) {
    feed.scrollTop = y;
    top = feed.scrollTop;
  }

  function startRaiseAnimation(target: number) {
    cancelRaiseAnimation();
    if (shouldReduceMotion()) {
      scrollTo(target);
      return;
    }
    const current = feed.scrollTop;
    const distance = target - current;
    if (Math.abs(distance) < 1) {
      scrollTo(target);
      return;
    }
    // If far away in history, jump within one screen so virtualization does not thrash during the glide.
    const maxGlide = feed.clientHeight * 1.5;
    if (Math.abs(distance) > maxGlide) {
      raiseFrom = target - Math.sign(distance) * feed.clientHeight;
      scrollTo(raiseFrom);
    } else {
      raiseFrom = current;
    }
    raiseStarted = performance.now();
    const step = (now: number) => {
      raiseAnim = undefined;
      if (!held || !feed.clientHeight) return;
      const liveTarget = raisedTarget();
      const t = Math.min(1, (now - raiseStarted) / RAISE_DURATION_MS);
      const eased = 1 - (1 - t) ** 3;
      const next = t >= 1 ? liveTarget : raiseFrom + (liveTarget - raiseFrom) * eased;
      scrollTo(next);
      update();
      if (t < 1) raiseAnim = requestAnimationFrame(step);
    };
    raiseAnim = requestAnimationFrame(step);
  }

  /** The end of the conversation, or the raised prompt while its answer is shorter than the remaining viewport. */
  function followEnd() {
    const end = clearance.offsetTop + dockSize + parseFloat(getComputedStyle(feed).paddingBottom) - feed.clientHeight;
    scrollTo(Math.max(end, raisedTarget()));
  }

  /** Room for the dock, and for the raised prompt to reach 82% viewport height. */
  function clear() {
    const start = raisedTop();
    const style = start ? getComputedStyle(feed) : null;
    const room = style
      ? raisedClearanceRoom(start, clearance.offsetTop, parseFloat(style.paddingTop), parseFloat(style.paddingBottom))
      : "0px";
    clearance.style.height = `max(${dockSize}px, ${room})`;
  }

  function prefetch(scrollHeight: number) {
    if (turns.length && ((!pinned && top < 4 * height) || scrollHeight <= height)) void chat.older();
  }

  function scroll() {
    if (restore || !feed.clientHeight) return;
    const nextTop = feed.scrollTop;
    const scrollHeight = feed.scrollHeight;
    // A programmatic scroll can arrive after the next streamed chunk has grown the feed.
    if ((pinned || held) && nextTop === top) return;
    // Content that shrank for a moment also moves the page, always to its very end.
    if (held && nextTop < top && scrollHeight - nextTop - feed.clientHeight <= 1) return schedule();
    cancelRaiseAnimation();
    held = false;
    pinned = nextPinned(pinned, top, nextTop, scrollHeight, feed.clientHeight);
    top = nextTop;
    update();
    prefetch(scrollHeight);
  }

  function onWheel(e: WheelEvent) {
    if (raiseAnim !== undefined) {
      cancelRaiseAnimation();
      held = false;
    }
    if (e.deltaY < 0) pinned = false, sent = null;
  }

  function onTouchStart(e: TouchEvent) {
    touching = true;
    touchY = e.touches[0]?.clientY ?? 0;
    if (raiseAnim !== undefined) {
      cancelRaiseAnimation();
      held = false;
    }
  }

  function onTouchMove(e: TouchEvent) {
    const y = e.touches[0]?.clientY;
    if (y === undefined) return;
    if (y > touchY + 2) pinned = false, sent = null;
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

  // A prompt that waits in the queue is raised when its turn starts, unless the user scrolled up meanwhile.
  createEffect(chat.sentPrompt, prompt => { sent = prompt; });
  createEffect(() => {
    const prompt = chat.sentPrompt();
    if (!prompt || !chat.active()) return null;
    const live = chat.live();
    const turn = [...chat.turns(), ...live ? [live] : []].find(({ id, entries: [first] }) =>
      id > prompt.after && first?.kind === "user" && byUser(first.origin));
    return turn ? turn.id : null;
  }, id => {
    if (id === null || !sent || id <= sent.after) return;
    sent = null;
    raised = id;
    held = true;
    pinned = false;
    animateRaise = true;
    cancelRaiseAnimation();
    schedule();
  });

  // Defer any DOM changes that resize observed ancestors to the next rendering step.
  let frame: number | undefined;
  function schedule() {
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      if (!feed.clientHeight) return;
      feed.style.setProperty("--dock-height", dockSize + "px");
      feed.parentElement?.style.setProperty("--dock-height", dockSize + "px");
      clear();
      const start = held ? raisedTop() : 0;
      if (start) {
        const target = raisedScrollTop(start, feed.clientHeight);
        if (animateRaise) {
          animateRaise = false;
          startRaiseAnimation(target);
        } else if (raiseAnim === undefined && Math.abs(feed.scrollTop - target) >= 1) {
          scrollTo(target);
        }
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
        dockSize = size;
        schedule();
        continue;
      }
      const liveId = liveRows.get(entry.target);
      if (liveId) {
        if (size) liveSize = { id: liveId(), height: size };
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
      if (raiseAnim !== undefined) raiseFrom += shift;
      // Writing the same place again would stop a fling.
      if (Math.abs(feed.scrollTop - top) >= 1) feed.scrollTop = top;
    }
    restore = false;
    if (changed || height !== previous || raised !== null) schedule();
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
      cancelRaiseAnimation();
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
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
    /** The turn in progress; the same element can go on to the next one. */
    observeLive(el: HTMLElement, id: () => number) {
      liveRows.set(el, id);
      resize.observe(el);
      return () => { resize.unobserve(el); liveRows.delete(el); };
    },
  };
}
