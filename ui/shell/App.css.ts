import { keyframes, style } from "@vanilla-extract/css";
import { backdropBlur } from "../shared/tokens/glass";
import { splashBackground } from "../shared/tokens/startup";
import { vars } from "../shared/tokens/theme.css";

const { stroke, zIndex, color, font, motion, space, radius } = vars;

const fadeIn = keyframes({
  from: { opacity: 0 },
  to: { opacity: 1 },
});

/** Black until a desktop is connected; the shell brings its own surface. */
export const root = style({
  height: "100%",
  background: splashBackground,
  color: color.text,
  fontFamily: font.family.ui,
  fontSize: font.size.sm,
});

/** Fades MainShell in over the black of the pages before it. */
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

/**
 * iOS blurs the top of an installed app unless a fixed element there declares a solid color, over 10px tall.
 * This one declares it and paints nothing.
 */
export const topEdge = style({
  position: "fixed",
  top: 0,
  insetInline: 0,
  zIndex: zIndex.banner,
  height: 12,
  pointerEvents: "none",
  backgroundColor: color.bg,
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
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

/** A whole screen over the app, black like those before it. */
export const over = style({ position: "fixed", inset: 0, zIndex: zIndex.banner, background: splashBackground });

export const switchHost = style({
  position: "fixed",
  top: `calc(${space[4]} + env(safe-area-inset-top))`,
  left: space[4],
  zIndex: zIndex.banner,
  background: color.surface,
  color: color.text,
  padding: space[2],
});
