import RefreshCw from "@lucide/solid/icons/refresh-cw";
import { createEffect, createSignal, onSettled } from "solid-js";
import {
  canPullDownFrom,
  followPullDown,
  hasPullRefresh,
  PULL_THRESHOLD,
  pullRefreshPeekSeq,
  runPullRefresh,
} from "../interactions/pullRefresh";
import * as css from "./PullRefresh.css";

type State = "idle" | "pulling" | "refreshing" | "peeking";

const MIN_SPIN_MS = 480;
const PEEK_MS = 1400;

/**
 * Global pull-to-refresh overlay. Consumes downward pulls only when a handler is registered
 * and every scrollable container under the finger is already at scrollTop === 0.
 */
export function PullRefresh(props: { surface: () => HTMLElement | undefined }) {
  const [state, setState] = createSignal<State>("idle");
  const [ready, setReady] = createSignal(false);
  let badge: HTMLDivElement | undefined;
  let peekTimer: number | undefined;
  let drag: ReturnType<typeof followPullDown> | undefined;

  function clearPeek() {
    clearTimeout(peekTimer);
    peekTimer = undefined;
  }

  function applyPullVars(offset: number) {
    if (!badge) return;
    const progress = Math.min(1, offset / PULL_THRESHOLD);
    badge.style.setProperty("--pull-y", `${offset.toFixed(1)}px`);
    badge.style.setProperty("--pull-o", String(Math.min(1, progress * 1.25)));
    badge.style.setProperty("--pull-deg", `${Math.round(progress * 240)}deg`);
  }

  // Trigger a gentle top-edge bounce peek when the app wants to hint pull-to-refresh.
  createEffect(pullRefreshPeekSeq, (seq) => {
    if (!seq || !hasPullRefresh() || state() === "pulling" || state() === "refreshing") return;
    clearPeek();
    // Restart animation cleanly if already peeking.
    setState(() => "idle");
    requestAnimationFrame(() => {
      if (state() !== "idle") return;
      setState(() => "peeking");
      peekTimer = window.setTimeout(() => {
        if (state() === "peeking") setState(() => "idle");
      }, PEEK_MS);
    });
  });

  async function trigger() {
    clearPeek();
    setReady(() => false);
    setState(() => "refreshing");
    const started = performance.now();
    try {
      await runPullRefresh();
    } finally {
      const wait = Math.max(0, MIN_SPIN_MS - (performance.now() - started));
      window.setTimeout(() => {
        if (state() === "refreshing") setState(() => "idle");
      }, wait);
    }
  }

  onSettled(() => {
    const surface = props.surface();
    if (!surface) return;

    function onStart(e: TouchEvent) {
      drag = undefined;
      if (state() === "refreshing" || !hasPullRefresh()) return;
      if (!canPullDownFrom(e, surface)) return;
      drag = followPullDown(e, {
        move(offset, isReady) {
          clearPeek();
          applyPullVars(offset);
          setReady(() => isReady);
          if (state() !== "pulling") setState(() => "pulling");
        },
        release(triggered) {
          if (triggered) {
            void trigger();
          } else {
            setReady(() => false);
            setState(() => "idle");
          }
        },
      });
    }

    function onMove(e: TouchEvent) {
      drag?.move(e);
    }

    function onEnd(e: TouchEvent) {
      drag?.end(e);
      drag = undefined;
    }

    surface.addEventListener("touchstart", onStart, { passive: true });
    surface.addEventListener("touchmove", onMove, { passive: true });
    surface.addEventListener("touchend", onEnd, { passive: false });
    surface.addEventListener("touchcancel", onEnd, { passive: true });

    return () => {
      clearPeek();
      surface.removeEventListener("touchstart", onStart);
      surface.removeEventListener("touchmove", onMove);
      surface.removeEventListener("touchend", onEnd);
      surface.removeEventListener("touchcancel", onEnd);
    };
  });

  return (
    <div
      ref={badge}
      class={css.indicator}
      data-state={state()}
      data-ready={ready() ? "yes" : undefined}
      role={state() === "refreshing" ? "status" : undefined}
      aria-label={state() === "refreshing" ? "다시 시도하는 중" : undefined}
      aria-hidden={state() === "refreshing" ? undefined : "true"}
    >
      <RefreshCw />
    </div>
  );
}
