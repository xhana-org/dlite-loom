import { keyframes, style } from "@vanilla-extract/css";
import logo from "../shared/dlite-loom.png";
import { vars } from "../shared/tokens/theme.css";

const { stroke, zIndex, color, font, motion, space, radius } = vars;

const shimmer = keyframes({
  from: { backgroundPosition: "160% 0" },
  to: { backgroundPosition: "-100% 0" },
});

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

export const splash = style({
  height: "100%",
  display: "grid",
  placeItems: "center",
  userSelect: "none",
});

export const logoMark = style({
  position: "relative",
  width: "76px",
  height: "76px",
  pointerEvents: "none",
});

export const logoBase = style({
  display: "block",
  width: "100%",
  height: "100%",
  objectFit: "contain",
  opacity: 0.42,
});

/** Diagonal skeleton-style sweep clipped to the logo's alpha silhouette. */
export const logoGlow = style({
  position: "absolute",
  inset: 0,
  maskImage: `url(${logo})`,
  WebkitMaskImage: `url(${logo})`,
  maskSize: "contain",
  WebkitMaskSize: "contain",
  maskRepeat: "no-repeat",
  WebkitMaskRepeat: "no-repeat",
  maskPosition: "center",
  WebkitMaskPosition: "center",
  background:
    "linear-gradient(112deg, transparent 22%, rgba(255, 255, 255, 0.22) 42%, rgba(255, 255, 255, 0.85) 50%, rgba(255, 255, 255, 0.22) 58%, transparent 78%)",
  backgroundSize: "260% 100%",
  animation: `${shimmer} 1.8s ${motion.ease.inOut} infinite`,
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
