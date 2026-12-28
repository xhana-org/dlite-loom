import { responsive } from "../../shared/tokens/responsive";
import { chromiumPrompt } from "./beforeInstallPrompt";
import { installed } from "./installed";
import { iosShareSheet } from "./iosShareSheet";

// Adding the page to the home screen. One common flow; each browser difference that the common
// flow cannot cover is a strategy in its own file, injected here in order of preference.

/** installed: already running from the home screen · prompt: the browser can ask itself ·
 * manual: the user follows steps · none: no way known (the page still works in a tab). */
export type InstallWay =
  | { kind: "installed" }
  | { kind: "prompt"; install: () => Promise<boolean> }
  | { kind: "manual"; steps: readonly string[] }
  | { kind: "none" };

export interface InstallStrategy {
  /** The way this browser offers, or null when the strategy does not apply here. */
  way(): InstallWay | null;
  /** Calls `changed` when the way may have changed (the browser became ready to prompt). */
  watch(changed: () => void): () => void;
}

const STRATEGIES: readonly InstallStrategy[] = [chromiumPrompt, iosShareSheet];

/** Browsers that install from their menu without an event (Firefox on Android, Samsung Internet). */
const MENU_STEPS = ["브라우저 메뉴(⋮)를 엽니다.", "'홈 화면에 추가' 또는 '설치'를 누릅니다."] as const;

const touch = () => matchMedia(responsive.touch).matches;

export function installWay(): InstallWay {
  if (installed()) return { kind: "installed" };
  for (const strategy of STRATEGIES) {
    const way = strategy.way();
    if (way) return way;
  }
  return touch() ? { kind: "manual", steps: MENU_STEPS } : { kind: "none" };
}

/** The steps by hand, whatever the browser offers now. `asks`: it is one that may ask itself, at some time. */
export function manualInstall(): { steps: readonly string[]; asks: boolean } {
  const way = iosShareSheet.way();
  return way?.kind === "manual" ? { steps: way.steps, asks: false } : { steps: MENU_STEPS, asks: true };
}

/** Calls `heard` with the new way whenever it may have changed (read `installWay` for now). */
export function watchInstall(heard: (way: InstallWay) => void): () => void {
  const tell = () => heard(installWay());
  const media = matchMedia("(display-mode: standalone)");
  media.addEventListener("change", tell);
  const stops = STRATEGIES.map((strategy) => strategy.watch(tell));
  return () => { media.removeEventListener("change", tell); for (const stop of stops) stop(); };
}
