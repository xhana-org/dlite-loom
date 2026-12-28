import { responsive } from "../tokens/responsive";

/** Whether this page runs as the installed app. */
export function installed(): boolean {
  return matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/**
 * A phone's or tablet's browser, where only the installed app is used. Told by the main input, a finger: a
 * computer with a touch screen still has its mouse for that, and an iPad's browser says it is a Mac.
 */
export const inPhoneBrowser = () => matchMedia(responsive.touch).matches && !installed();
