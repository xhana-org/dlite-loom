export const startupBackground = "#1F1D1D";
/** Pure black for OS splash screen and initial boot so dark-backdrop icons blend seamlessly. */
export const splashBackground = "#000000";
/** One sweep over the logo and the pause after it. */
export const GLOW_MS = 1900;
/** Keeps every logo on the page at the same point of the sweep, whenever it was put there. */
export const inStep = (glow: HTMLElement) => { glow.style.animationDelay = `${-(performance.now() % GLOW_MS)}ms`; };
