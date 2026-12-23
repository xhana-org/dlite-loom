import { createSignal } from "solid-js";

// The sizes of the panes around the chat, kept on this device.

export type Sizes = {
  /** The preview's width, in % of the stage. */
  preview: number;
  /** The right column's width, in % of the stage. */
  sidebar_right: number;
  /** Heights in px. */
  header: number;
  footer: number;
  composer: number;
};

const KEY = "loom.dockSizes";
const FIRST: Sizes = { preview: 50, sidebar_right: 30, header: 120, footer: 120, composer: 36 };
export const LIMITS: Record<keyof Sizes, readonly [min: number, max: number]> = {
  preview: [25, 75], sidebar_right: [15, 75], header: [40, 600], footer: [40, 600], composer: [28, 160],
};

const clamp = (key: keyof Sizes, value: number) => Math.min(LIMITS[key][1], Math.max(LIMITS[key][0], value));

function read(): Sizes {
  const sizes = { ...FIRST };
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    for (const key of Object.keys(sizes) as (keyof Sizes)[]) {
      if (Number.isFinite(kept?.[key])) sizes[key] = clamp(key, kept[key]);
    }
  } catch {}
  return sizes;
}

// `latest` is the same value outside signals, for keeping what was just set (UI 4-2).
let latest = read();
const [sizes, publish] = createSignal(latest);
export { sizes };
export const firstSize = (key: keyof Sizes) => FIRST[key];

export function resize(key: keyof Sizes, value: number) {
  const next = clamp(key, value);
  if (!Number.isFinite(next) || latest[key] === next) return;
  latest = { ...latest, [key]: next };
  publish(() => latest);
}
/** Keeps the sizes for the next run: when a drag ends, not on its every move. */
export function keepSizes() {
  try { localStorage.setItem(KEY, JSON.stringify(latest)); } catch {}
}
