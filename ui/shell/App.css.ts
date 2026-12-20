import { keyframes, style } from "@vanilla-extract/css";
import logo from "../shared/dlite-loom.png";
import { splashBackground } from "../shared/tokens/startup";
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

export const root = style({
  height: "100%",
  background: splashBackground,
  color: color.text,
  fontFamily: font.family.ui,
  fontSize: font.size.sm,
});

/** Fades the app surface (#1F1D1D) cleanly over the full-black splash on entry. */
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
  height: "100%",
  background: splashBackground,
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
  width: "76px",
  height: "76px",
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
  backdropFilter: "blur(2px)",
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
  background: color.raised,
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  fontSize: font.size.xs,
});
