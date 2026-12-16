import { createSignal } from "solid-js";

/** Default window (ms) within which recent input counts as active. */
export const DEFAULT_ACTIVE_WINDOW_MS = 60_000;

const INPUT_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

const [lastActive, setLastActive] = createSignal(Date.now());
const [visible, setVisible] = createSignal(typeof document === "undefined" ? true : !document.hidden);
const listeners = new Set<(at: number) => void>();
let started = false;

function markActive() {
  const now = Date.now();
  setLastActive(() => now);
  if (!visible()) return;
  for (const fn of listeners) fn(now);
}

function handleVisibility() {
  const shown = !document.hidden;
  setVisible(() => shown);
  if (shown) markActive();
}

/** Observes window/document input and visibility once for the whole UI. */
export function startUserActivity() {
  if (started || typeof window === "undefined") return;
  started = true;
  setVisible(() => !document.hidden);
  for (const event of INPUT_EVENTS) window.addEventListener(event, markActive, { passive: true });
  window.addEventListener("focus", markActive);
  document.addEventListener("visibilitychange", handleVisibility);
}

/** Timestamp (ms) of the user's most recent interaction or focus. */
export const lastActiveAt = lastActive;

/** Whether the app window/tab is currently visible. */
export const userVisible = visible;

/** True when the window is visible and the user interacted within `windowMs`. */
export const isUserActive = (windowMs = DEFAULT_ACTIVE_WINDOW_MS) =>
  visible() && Date.now() - lastActive() < windowMs;

/** Subscribes to user activity events while visible. Returns an unsubscribe callback. */
export function onUserActive(listener: (at: number) => void): () => void {
  startUserActivity();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * Runs `task` immediately, then every `intervalMs` only while the user is active.
 * When the user returns after being idle/hidden for at least `intervalMs`, runs immediately.
 */
export function everyActive(intervalMs: number, task: () => void): () => void {
  startUserActivity();
  let lastRun = 0;
  const run = () => {
    lastRun = Date.now();
    task();
  };
  run();
  const unsubscribe = onUserActive(now => {
    if (now - lastRun >= intervalMs) run();
  });
  const clock = window.setInterval(() => {
    if (isUserActive(intervalMs)) run();
  }, intervalMs);
  return () => {
    clearInterval(clock);
    unsubscribe();
  };
}
