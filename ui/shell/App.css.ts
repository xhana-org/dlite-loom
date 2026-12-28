import { keyframes, style } from "@vanilla-extract/css";
import { backdropBlur } from "../shared/tokens/glass";
import { splashBackground } from "../shared/tokens/startup";
import { vars } from "../shared/tokens/theme.css";

export { lift } from "../shared/components/StartScreen.css";

const { stroke, zIndex, color, font, motion, space, radius } = vars;

const fadeIn = keyframes({
  from: { opacity: 0 },
  to: { opacity: 1 },
});

export const root = style({
  height: "100%",
  background: color.bg,
  color: color.text,
  fontFamily: font.family.ui,
  fontSize: font.size.sm,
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
  position: "fixed", top: space[4], left: space[4], zIndex: zIndex.banner,
  background: color.surface, color: color.text, padding: space[2],
});
