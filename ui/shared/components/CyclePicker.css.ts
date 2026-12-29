import { createGlobalVar, globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { responsive } from "../tokens/responsive";
import { vars } from "../tokens/theme.css";

const { color, font, motion, radius, size, space } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

/** Horizontal drag offset during a swipe; non-inherited so dragging restyles only the active label. */
export const cycleX = createGlobalVar("cycle-x", { syntax: "<length>", inherits: false, initialValue: "0px" });

export const picker = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[0.5],
  flex: "0 0 auto",
  height: size[8],
  paddingInline: space[0.5],
  borderRadius: radius.sm,
  background: "transparent",
  color: color.text,
  userSelect: "none",
  touchAction: "pan-y",
  outline: "none",
  transition: `background ${ease}, box-shadow ${ease}`,
  selectors: {
    "&:hover:not([aria-disabled=true])": {
      background: tint(color.text, 4),
    },
    "&:focus-within:not([aria-disabled=true])": {
      background: tint(color.text, 5),
    },
    "&[aria-disabled=true]": {
      opacity: 0.4,
      pointerEvents: "none",
    },
  },
  "@media": {
    [responsive.touch]: { height: size[9] },
    [responsive.compact]: { height: size[9] },
  },
});

export const chevron = style({
  display: "grid",
  placeItems: "center",
  width: size[6.5],
  height: size[6.5],
  flexShrink: 0,
  padding: 0,
  margin: 0,
  border: "none",
  borderRadius: radius.sm,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  outline: "none",
  transition: `background ${ease}, color ${ease}, opacity ${ease}`,
  selectors: {
    "&:hover:enabled": {
      background: tint(color.text, 8),
      color: color.text,
    },
    "&:active:enabled": {
      color: color.accent,
    },
    "&:disabled": {
      opacity: 0.25,
      cursor: "default",
    },
  },
  "@media": {
    [responsive.touch]: { width: size[8], height: size[8] },
    [responsive.compact]: { width: size[7], height: size[8] },
  },
});

globalStyle(`${chevron} > svg.lucide`, {
  width: vars.icon.md,
  height: vars.icon.md,
});

export const viewport = style({
  display: "grid",
  placeItems: "center",
  overflow: "clip",
  minWidth: `calc(${size[12]} * 1.6)`,
  height: "100%",
  paddingInline: space[3],
  cursor: "grab",
  selectors: {
    [`${picker}[data-swiping] &`]: {
      cursor: "grabbing",
    },
  },
  "@media": {
    [responsive.compact]: {
      minWidth: size[12],
      paddingInline: space[1.5],
    },
  },
});

export const option = style({
  gridArea: "1 / 1",
  whiteSpace: "nowrap",
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  color: color.text,
  visibility: "hidden",
  pointerEvents: "none",
  selectors: {
    "&[data-active]": {
      visibility: "visible",
      transform: `translateX(${cycleX})`,
      transition: `transform ${motion.duration.fast} ${motion.ease.out}`,
    },
    [`${picker}[data-swiping] &[data-active]`]: {
      transition: "none",
    },
  },
  "@media": {
    [responsive.reducedMotion]: {
      selectors: {
        "&[data-active]": { transition: "none" },
      },
    },
  },
});
