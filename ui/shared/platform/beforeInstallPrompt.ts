import type { InstallStrategy } from "./install";

// Chromium (Chrome, Edge, Samsung Internet on Android): the browser fires `beforeinstallprompt`
// when the page is installable; holding the event lets a button ask at the right moment.

interface PromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** The webgate was there first and may have caught the event (ui/webgate/webgate.ts). Its name never changes. */
declare global { var loomInstallPrompt: Event | undefined; }
let held = (globalThis.loomInstallPrompt as PromptEvent | undefined) ?? null;
const listeners = new Set<() => void>();
const tell = () => { for (const heard of listeners) heard(); };

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  held = event as PromptEvent;
  tell();
});
window.addEventListener("appinstalled", () => { held = null; tell(); });

export const chromiumPrompt: InstallStrategy = {
  way() {
    const event = held;
    if (!event) return null;
    return {
      kind: "prompt",
      install: async () => {
        held = null;
        await event.prompt();
        const { outcome } = await event.userChoice;
        tell();
        return outcome === "accepted";
      },
    };
  },
  watch(changed) {
    listeners.add(changed);
    return () => { listeners.delete(changed); };
  },
};
