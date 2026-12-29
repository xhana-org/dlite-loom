import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { responsive } from "../tokens/responsive";
import { vars } from "../tokens/theme.css";

const { color, motion, radius, size, space, stroke } = vars;
const snap = `240ms cubic-bezier(0.16, 1, 0.3, 1)`;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

const trackW = `calc(${size[12]} * 1.15)`;
const trackH = size[6.5];
const touchTrackH = size[7];
const inset = space[0.5];
const coreSize = `calc(${trackH} - ${inset} * 2 - ${stroke[1]} * 2)`;
const touchCoreSize = `calc(${touchTrackH} - ${inset} * 2 - ${stroke[1]} * 2)`;

export const toggle = style({
  position: "relative",
  display: "inline-flex",
  alignItems: "center",
  flex: "0 0 auto",
  width: trackW,
  height: trackH,
  padding: 0,
  margin: 0,
  borderRadius: 0,
  background: color.bg,
  border: `${stroke[1]} solid ${tint(color.text, 18)}`,
  cursor: "pointer",
  userSelect: "none",
  outline: "none",
  overflow: "hidden",
  transition: `border-color ${snap}, box-shadow ${snap}, background ${snap}`,
  selectors: {
    "&:hover:enabled": {
      borderColor: tint(color.text, 36),
    },
    "&[aria-checked=true]": {
      background: tint(color.white, 8),
      borderColor: tint(color.white, 72),
      boxShadow: `0 0 ${space[2.5]} ${tint(color.white, 20)}, inset 0 0 ${space[1.5]} ${tint(color.white, 12)}`,
    },
    "&[aria-checked=true]:hover:enabled": {
      borderColor: color.white,
      boxShadow: `0 0 ${space[3]} ${tint(color.white, 30)}, inset 0 0 ${space[2]} ${tint(color.white, 16)}`,
    },
    "&:focus-visible": {
      boxShadow: `0 0 0 ${stroke[1]} ${color.white}`,
    },
    "&:disabled": {
      opacity: 0.35,
      cursor: "default",
    },
  },
  "@media": {
    [responsive.touch]: {
      width: `calc(${size[12]} * 1.25)`,
      height: size[7],
    },
    [responsive.compact]: {
      width: `calc(${size[12]} * 1.25)`,
      height: size[7],
    },
    [responsive.reducedMotion]: {
      transition: "none",
    },
  },
});

// Override MainShell's :where(.layout button) defaults cleanly.
globalStyle(`button.${toggle}${toggle}`, {
  padding: 0,
  borderRadius: 0,
  background: color.bg,
});
globalStyle(`button.${toggle}${toggle}[aria-checked=true]`, {
  background: tint(color.white, 8),
});

/** Subtle pixel-matrix grid inside the chamber; brightens into horizontal scanlines when active. */
export const matrix = style({
  position: "absolute",
  inset: stroke[1],
  pointerEvents: "none",
  backgroundImage: `radial-gradient(${tint(color.text, 18)} 1px, transparent 1px)`,
  backgroundSize: "4px 4px",
  opacity: 0.7,
  transition: `opacity ${snap}, background-image ${snap}`,
  selectors: {
    [`${toggle}[aria-checked=true] &`]: {
      backgroundImage: `repeating-linear-gradient(to bottom, ${tint(color.white, 16)} 0px, ${tint(color.white, 16)} 1px, transparent 1px, transparent 3px)`,
      backgroundSize: "100% 3px",
      opacity: 1,
    },
  },
});

/** Micro power glyph (`O` on left, `|` on right — each shows on the open half opposite the core). */
export const glyph = style({
  position: "absolute",
  insetBlock: 0,
  display: "grid",
  placeItems: "center",
  width: `calc(50% - ${space[0.5]})`,
  pointerEvents: "none",
  transition: `opacity ${ease}`,
  selectors: {
    "&[data-side=off]": {
      left: inset,
      opacity: 0,
    },
    "&[data-side=off]::before": {
      content: '""',
      boxSizing: "border-box",
      width: size[2],
      height: size[2],
      borderRadius: radius.full,
      border: `${stroke[1]} solid ${color.white}`,
    },
    [`${toggle}[aria-checked=true] &[data-side=off]`]: {
      opacity: 0.72,
    },
    "&[data-side=on]": {
      right: inset,
      opacity: 0.4,
    },
    "&[data-side=on]::before": {
      content: '""',
      width: stroke[1],
      height: "40%",
      background: color.textMuted,
    },
    [`${toggle}[aria-checked=true] &[data-side=on]`]: {
      opacity: 0,
    },
  },
});

/** Sliding sharp-edged square cyber core block; lights up pure white when active. */
export const core = style({
  position: "absolute",
  top: inset,
  bottom: inset,
  left: inset,
  width: coreSize,
  borderRadius: 0,
  background: tint(color.text, 14),
  border: `${stroke[1]} solid ${tint(color.text, 34)}`,
  boxSizing: "border-box",
  pointerEvents: "none",
  display: "grid",
  placeItems: "center",
  transition: `left ${snap}, background ${snap}, border-color ${snap}, box-shadow ${snap}`,
  selectors: {
    "&::after": {
      content: '""',
      boxSizing: "border-box",
      width: size[2],
      height: size[2],
      borderRadius: radius.full,
      background: "transparent",
      border: `${stroke[1]} solid ${tint(color.text, 52)}`,
      transition: `width ${snap}, height ${snap}, border-radius ${snap}, background ${snap}, border-color ${snap}`,
    },
    [`${toggle}:hover:enabled &`]: {
      background: tint(color.text, 22),
      borderColor: tint(color.text, 52),
    },
    [`${toggle}[aria-checked=true] &`]: {
      left: `calc(100% - ${coreSize} - ${inset})`,
      background: color.white,
      borderColor: color.white,
      boxShadow: `0 0 ${space[2]} ${tint(color.white, 65)}`,
    },
    [`${toggle}[aria-checked=true] &::after`]: {
      width: stroke[2],
      height: "46%",
      borderRadius: 0,
      borderColor: "transparent",
      background: color.bg,
    },
  },
  "@media": {
    [responsive.touch]: {
      width: touchCoreSize,
      selectors: {
        [`${toggle}[aria-checked=true] &`]: {
          left: `calc(100% - ${touchCoreSize} - ${inset})`,
        },
      },
    },
    [responsive.compact]: {
      width: touchCoreSize,
      selectors: {
        [`${toggle}[aria-checked=true] &`]: {
          left: `calc(100% - ${touchCoreSize} - ${inset})`,
        },
      },
    },
    [responsive.reducedMotion]: {
      transition: "none",
    },
  },
});

/** Pixel-stream particle overlay fired on toggle transitions (matching ScreenNav's scanline FX). */
export const fx = style({
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  pointerEvents: "none",
});
