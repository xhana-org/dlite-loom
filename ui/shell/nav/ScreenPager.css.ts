import { createGlobalVar, globalStyle, keyframes, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";

const { color, motion, radius, size, stroke } = vars;

const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const springReturn = `300ms cubic-bezier(0.22, 1.35, 0.36, 1)`;
const trackMinW = size[10];

/** Signed horizontal pull offset (px); inherited by the orb. */
export const joyX = createGlobalVar("joy-x", { syntax: "<length>", inherits: true, initialValue: "0px" });
/** Snapshot of joyX at the exact moment a gravity snap fires, so releasing does not pull the snap back to center. */
export const snapFrom = createGlobalVar("snap-from", { syntax: "<length>", inherits: true, initialValue: "0px" });
/** Unsigned horizontal pull distance (px); drives the tension tether length. */
export const joyDist = createGlobalVar("joy-dist", { syntax: "<length>", inherits: true, initialValue: "0px" });
/** Normalized pull magnitude (0–1) toward the switch threshold; drives squash-and-stretch. */
export const joyMag = createGlobalVar("joy-mag", { syntax: "<number>", inherits: true, initialValue: "0" });

const orbEnter = keyframes({
  "0%": {
    opacity: 0,
    transform: "translate(-50%, -50%) scale(0.2)",
  },
  "55%": {
    opacity: 1,
    transform: "translate(-50%, -50%) scale(1.22)",
  },
  "100%": {
    opacity: 0.92,
    transform: "translate(-50%, -50%) scale(1)",
  },
});

const ringBreathe = keyframes({
  "0%, 100%": {
    opacity: 0.16,
    transform: "translate(-50%, -50%) scale(0.92)",
  },
  "50%": {
    opacity: 0.34,
    transform: "translate(-50%, -50%) scale(1.16)",
  },
});

// Gravity escape snap: orb breaks free from its pulled position and shoots straight into the target chevron.
const snapRight = keyframes({
  "0%": {
    opacity: 1,
    transform: `translate(-50%, -50%) translateX(${snapFrom}) scaleX(3.2) scaleY(0.55)`,
  },
  "50%": {
    opacity: 1,
    transform: "translate(-50%, -50%) translateX(46px) scaleX(4.8) scaleY(0.32)",
  },
  "100%": {
    opacity: 0,
    transform: "translate(-50%, -50%) translateX(64px) scaleX(1.2) scaleY(0.1)",
  },
});

const snapLeft = keyframes({
  "0%": {
    opacity: 1,
    transform: `translate(-50%, -50%) translateX(${snapFrom}) scaleX(3.2) scaleY(0.55)`,
  },
  "50%": {
    opacity: 1,
    transform: "translate(-50%, -50%) translateX(-46px) scaleX(4.8) scaleY(0.32)",
  },
  "100%": {
    opacity: 0,
    transform: "translate(-50%, -50%) translateX(-64px) scaleX(1.2) scaleY(0.1)",
  },
});

export const pager = style({
  display: "flex",
  alignItems: "center",
  flex: "1 1 0",
  minWidth: 0,
  height: size[8],
  overflow: "clip",
  userSelect: "none",
  "@media": {
    [responsive.touch]: { height: size[9] },
    [responsive.compact]: { height: size[9] },
  },
});

export const chevron = style({
  position: "relative",
  zIndex: 1,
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
      color: color.text,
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
  minWidth: trackMinW,
  height: "100%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  overflow: "visible",
  cursor: "grab",
  touchAction: "none",
  outline: "none",
  selectors: {
    "&[data-dragging]": {
      cursor: "grabbing",
    },
    "&:focus-visible": {
      boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}`,
      borderRadius: radius.md,
    },
  },
});

export const field = style({
  position: "relative",
  width: "100%",
  height: "100%",
  pointerEvents: "none",
});

/** Subtle gravity halo breathing around the center orb on hover; collapses while dragging. */
export const ring = style({
  position: "absolute",
  left: "50%",
  top: "50%",
  width: "15px",
  height: "15px",
  borderRadius: radius.full,
  border: `${stroke[1]} solid ${tint(color.text, 48)}`,
  opacity: 0,
  transform: "translate(-50%, -50%) scale(0.4)",
  willChange: "transform, opacity",
  transition: `transform 220ms ${motion.ease.out}, opacity ${ease}`,
  selectors: {
    [`${track}:is(:hover, :focus-visible):not([data-dragging]):not([data-released]):not([data-snap]) &`]: {
      opacity: 0.24,
      animation: `${ringBreathe} 2.2s ${motion.ease.inOut} infinite`,
    },
    [`${track}[data-dragging] &`]: {
      animation: "none",
      opacity: `calc(0.22 * (1 - ${joyMag} * 0.7))`,
      transform: `translate(-50%, -50%) scale(calc(0.85 - ${joyMag} * 0.35))`,
    },
  },
  "@media": {
    [responsive.reducedMotion]: {
      animation: "none",
      transition: "none",
    },
  },
});

/** 1px gravity filament stretching between center origin and the pulled orb; snaps clean on switch. */
export const tether = style({
  position: "absolute",
  left: "50%",
  top: "50%",
  width: joyDist,
  height: "1px",
  borderRadius: radius.full,
  opacity: 0,
  pointerEvents: "none",
  willChange: "width, opacity",
  transition: `opacity ${ease}`,
  selectors: {
    [`${track}[data-dragging][data-dir="1"]:not([data-snap]) &`]: {
      opacity: `calc(0.15 + ${joyMag} * 0.5)`,
      transform: "translate(0, -50%)",
      background: `linear-gradient(90deg, ${tint(color.text, 8)} 0%, ${tint(color.text, 75)} 100%)`,
    },
    [`${track}[data-dragging][data-dir="-1"]:not([data-snap]) &`]: {
      opacity: `calc(0.15 + ${joyMag} * 0.5)`,
      transform: "translate(-100%, -50%)",
      background: `linear-gradient(270deg, ${tint(color.text, 8)} 0%, ${tint(color.text, 75)} 100%)`,
    },
  },
});

/** Central magnetic light orb: hidden at idle, stretches with volume-preserving physics on pull, snaps on switch. */
export const orb = style({
  position: "absolute",
  left: "50%",
  top: "50%",
  width: "4.5px",
  height: "4.5px",
  borderRadius: radius.full,
  background: color.text,
  boxShadow: `0 0 6px ${tint(color.text, 72)}, 0 0 14px ${tint(color.text, 34)}`,
  opacity: 0,
  transform: "translate(-50%, -50%) scale(0.2)",
  willChange: "transform, opacity",
  transition: `transform ${springReturn}, opacity 200ms ${motion.ease.standard}, box-shadow ${ease}`,
  selectors: {
    [`${track}:is(:hover, :focus-visible):not([data-dragging]):not([data-released]):not([data-snap]) &`]: {
      opacity: 0.92,
      transform: "translate(-50%, -50%) scale(1)",
      animation: `${orbEnter} 260ms ${motion.ease.out} both`,
    },
    [`${track}[data-dragging]:not([data-snap]) &`]: {
      animation: "none",
      opacity: 1,
      transform: `translate(-50%, -50%) translateX(${joyX}) scaleX(calc(1 + ${joyMag} * 3.4)) scaleY(calc(1 - ${joyMag} * 0.46))`,
      boxShadow: `0 0 8px ${tint(color.text, 85)}, 0 0 18px ${tint(color.text, 48)}`,
      transition: `opacity ${ease}, box-shadow ${ease}`,
    },
    [`${track}[data-armed]:not([data-snap]) &`]: {
      boxShadow: `0 0 5px ${color.text}, 0 0 14px ${color.text}, 0 0 24px ${tint(color.text, 70)}`,
    },
    [`${track}[data-snap="1"] &`]: {
      animation: `${snapRight} 260ms cubic-bezier(0.22, 0.85, 0.3, 1) forwards`,
    },
    [`${track}[data-snap="-1"] &`]: {
      animation: `${snapLeft} 260ms cubic-bezier(0.22, 0.85, 0.3, 1) forwards`,
    },
    ":root[data-theme='light'] &": {
      boxShadow: `0 0 4px ${tint(color.text, 28)}`,
    },
    [`:root[data-theme='light'] ${track}[data-armed]:not([data-snap]) &`]: {
      boxShadow: `0 0 7px ${tint(color.text, 45)}`,
    },
  },
  "@media": {
    [responsive.reducedMotion]: {
      animation: "none",
      transition: "none",
    },
  },
});

globalStyle(`[data-reduce="yes"] :is(${ring}, ${tether}, ${orb})`, {
  animation: "none",
  transition: "none",
});
