import { keyframes, style } from "@vanilla-extract/css";
import logo from "../shared/dlite-loom.png";
import { splashBackground } from "../shared/tokens/startup";
import { backdropBlur } from "../shared/tokens/glass";
import { neutral, vars } from "../shared/tokens/theme.css";

const { stroke, zIndex, color, font, motion, space, radius } = vars;

/** Sweeps completely off-screen left → right, then pauses off-screen so loop reset is invisible. */
const shimmer = keyframes({
  "0%": { transform: "translateX(-100%)" },
  "72%": { transform: "translateX(100%)" },
  "100%": { transform: "translateX(100%)" },
});

const fadeIn = keyframes({
  from: { opacity: 0 },
  to: { opacity: 1 },
});

/** Softly settles from the larger OS splash icon into the monochrome skeleton mark. */
const logoEnter = keyframes({
  from: { opacity: 0, transform: "scale(1.08)" },
  to: { opacity: 1, transform: "scale(1)" },
});

/** Gradually lifts the splash backdrop from pure black (#000) to the app surface (#1F1D1D). */
const backdropLift = keyframes({
  from: { backgroundColor: splashBackground },
  to: { backgroundColor: color.bg },
});

export const root = style({
  height: "100%",
  background: color.bg,
  color: color.text,
  fontFamily: font.family.ui,
  fontSize: font.size.sm,
  animation: `${backdropLift} 900ms ${motion.ease.out} both`,
  "@media": {
    "(prefers-reduced-motion: reduce)": {
      animation: "none",
    },
  },
});

/** Fades MainShell cleanly over the already-lifted root surface without exposing black underneath. */
export const shellStage = style({
  height: "100%",
  background: color.bg,
  animation: `${fadeIn} 280ms ${motion.ease.out}`,
  "@media": {
    "(prefers-reduced-motion: reduce)": {
      animation: "none",
    },
  },
});

export const splash = style({
  flex: 1,
  height: "100%",
  display: "grid",
  placeItems: "center",
  userSelect: "none",
});

export const splashCenter = style({
  position: "relative",
  display: "grid",
  placeItems: "center",
});

/** Anchored below the logo without shifting the logo's centered position. */
export const splashCaption = style({
  position: "absolute",
  top: `calc(100% + ${space[4]})`,
  left: "50%",
  transform: "translateX(-50%)",
  margin: 0,
  whiteSpace: "nowrap",
  fontSize: font.size.xs,
  color: color.textMuted,
  animation: `${fadeIn} ${motion.duration.enter} ${motion.ease.out}`,
});

/** Monochrome silhouette clipped by the logo's alpha channel. */
export const logoMark = style({
  position: "relative",
  width: "108px",
  height: "108px",
  overflow: "hidden",
  pointerEvents: "none",
  background: `rgb(from ${neutral.text} r g b / 0.16)`,
  maskImage: `url(${logo})`,
  WebkitMaskImage: `url(${logo})`,
  maskSize: "contain",
  WebkitMaskSize: "contain",
  maskRepeat: "no-repeat",
  WebkitMaskRepeat: "no-repeat",
  maskPosition: "center",
  WebkitMaskPosition: "center",
  animation: `${logoEnter} ${motion.duration.base} ${motion.ease.out}`,
  "@media": {
    "(prefers-reduced-motion: reduce)": {
      animation: "none",
    },
  },
});

/** Diagonal monochrome skeleton sheen sweeping smoothly across the masked silhouette. */
export const logoGlow = style({
  position: "absolute",
  inset: "-25%",
  willChange: "transform",
  background: `linear-gradient(112deg, transparent 34%, rgb(from ${neutral.text} r g b / 0.18) 44%, rgb(from ${neutral.text} r g b / 0.62) 50%, rgb(from ${neutral.text} r g b / 0.18) 56%, transparent 66%)`,
  animation: `${shimmer} 1.9s linear infinite`,
  "@media": {
    "(prefers-reduced-motion: reduce)": {
      animation: "none",
      opacity: 0,
    },
  },
});

export const notice = style({
  margin: 0,
  padding: space[5],
  textAlign: "center",
  color: color.textMuted,
});

/** Quiet reconnect veil over the workspace after a brief grace window. */
export const reconnectOverlay = style({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.banner,
  display: "grid",
  placeItems: "center",
  background: `rgb(from ${color.bg} r g b / 0.45)`,
  ...backdropBlur(vars.glass.blur.veil),
  animation: `${fadeIn} ${motion.duration.enter} ${motion.ease.out}`,
});

/** Shown only when the host version differs and user action (app update) is required. */
export const banner = style({
  position: "fixed",
  left: "50%",
  bottom: `max(${space[5]}, env(safe-area-inset-bottom))`,
  transform: "translateX(-50%)",
  padding: `${space[2]} ${space[3]}`,
  borderRadius: radius.full,
  zIndex: zIndex.banner,
  background: color.surface,
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  fontSize: font.size.xs,
});

/** The pairing screen over the app. */
export const pairing = style({ position: "fixed", inset: 0, zIndex: zIndex.banner, background: color.bg });

export const switchHost = style({
  position: "fixed", top: space[4], left: space[4], zIndex: zIndex.banner,
  background: color.surface, color: color.text, padding: space[2],
});
