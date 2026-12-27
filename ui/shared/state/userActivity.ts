import { reportInput } from "../../services/userActivity";
import { connectedHosts } from "./hostDirectory";

const INPUT_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "beforeinput"] as const;
const INPUT_INTERVAL_MS = 10_000;

/** Only direct input in this document can report activity. No focus, layout or host events. */
export function startUserActivity() {
  const sent = new Map<string, number>();
  function input(event: Event) {
    if (!event.isTrusted || document.hidden) return;
    const now = performance.now();
    for (const host of connectedHosts()) {
      if (now - (sent.get(host.id) ?? -Infinity) < INPUT_INTERVAL_MS) continue;
      sent.set(host.id, now);
      void reportInput(host).catch(() => {
        if (sent.get(host.id) === now) sent.delete(host.id);
      });
    }
  }
  for (const name of INPUT_EVENTS) window.addEventListener(name, input, { capture: true, passive: true });
  return () => {
    for (const name of INPUT_EVENTS) window.removeEventListener(name, input, true);
  };
}
