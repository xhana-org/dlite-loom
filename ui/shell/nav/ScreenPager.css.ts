import { createGlobalVar, globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";

const { color, motion, radius, size, stroke } = vars;

const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const springBack = `${motion.duration.base} ${motion.ease.out}`;
const thumbW = size[10];
const thumbH = size[4.5];

/** Horizontal joystick displacement from center; non-inherited so dragging restyles only the handle. */
export const joyX = createGlobalVar("joy-x", { syntax: "<length>", inherits: false, initialValue: "0px" });

export const pager = style({
  display: "flex",
  alignItems: "center",
  flex: "1 1 0",
  minWidth: 0,
  height: size[8],
  userSelect: "none",
  "@media": {
    [responsive.touch]: { height: size[9] },
    [responsive.compact]: { height: size[9] },
  },
});

export const chevron = style({
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  flexShrink: 0,
  padding: 0,
  margin: 0,
  border: "none",
  borderRadius: radius.lg,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  outline: "none",
  transition: `background ${ease}, color ${ease}, opacity ${ease}`,
  "@media": {
    [responsive.touch]: { width: size[9], height: size[9] },
    [responsive.compact]: { width: size[9], height: size[9] },
  },
  selectors: {
    "&:hover:enabled": {
      background: tint(color.text, 7),
      color: color.text,
    },
    "&[data-pulling]": {
      color: color.accent,
    },
    "&:disabled": {
      opacity: 0.25,
      cursor: "default",
    },
    "&:focus-visible": {
      boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}`,
    },
  },
});

globalStyle(`${chevron} > svg.lucide`, {
  width: vars.icon.lg,
  height: vars.icon.lg,
});

export const track = style({
  position: "relative",
  flex: "1 1 0",
  minWidth: thumbW,
  height: "100%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  overflow: "clip",
  cursor: "grab",
  touchAction: "none",
  outline: "none",
  selectors: {
    "&[data-dragging]": {
      cursor: "grabbing",
    },
    "&:focus-visible": {
      boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}`,
    },
  },
});

export const handle = style({
  boxSizing: "border-box",
  width: thumbW,
  height: thumbH,
  borderRadius: 0,
  background: tint(color.text, 7),
  border: `${stroke[1]} solid ${tint(color.text, 22)}`,
  pointerEvents: "none",
  transform: `translateX(${joyX})`,
  transition: `transform ${springBack}, background ${ease}, border-color ${ease}`,
  selectors: {
    [`${track}:hover &`]: {
      background: tint(color.text, 12),
      borderColor: tint(color.text, 38),
    },
    [`${track}[data-dragging] &`]: {
      background: tint(color.accent, 14),
      borderColor: color.accent,
      transition: `background ${ease}, border-color ${ease}`,
    },
  },
  "@media": {
    [responsive.touch]: {
      width: size[10],
      height: size[5.5],
    },
    [responsive.compact]: {
      width: size[10],
      height: size[5.5],
    },
    [responsive.reducedMotion]: {
      transition: "none",
    },
  },
});
