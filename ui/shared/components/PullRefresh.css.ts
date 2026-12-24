import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { vars } from "../tokens/theme.css";

const { color, icon, motion, radius, shadow, space, stroke, zIndex } = vars;

const spin = keyframes({
  to: { transform: "rotate(360deg)" },
});

/** Bounces down twice from the top edge to hint pull-to-refresh, then retreats. */
const peekBounce = keyframes({
  "0%": { transform: "translate(-50%, -64px)", opacity: 0 },
  "24%": { transform: "translate(-50%, 24px)", opacity: 1 },
  "38%": { transform: "translate(-50%, 10px)", opacity: 1 },
  "54%": { transform: "translate(-50%, 26px)", opacity: 1 },
  "74%": { transform: "translate(-50%, 20px)", opacity: 1 },
  "100%": { transform: "translate(-50%, -64px)", opacity: 0 },
});

const peekTurn = keyframes({
  "0%": { transform: "rotate(-60deg)" },
  "54%": { transform: "rotate(120deg)" },
  "100%": { transform: "rotate(180deg)" },
});

export const indicator = style({
  position: "fixed",
  top: `max(${space[3]}, env(safe-area-inset-top))`,
  left: "50%",
  zIndex: zIndex.banner,
  display: "grid",
  placeItems: "center",
  width: "40px",
  height: "40px",
  borderRadius: radius.full,
  background: color.surface,
  border: `${stroke[1]} solid ${color.border}`,
  boxShadow: shadow.float,
  color: color.textMuted,
  pointerEvents: "none",
  transform: "translate(-50%, -64px)",
  opacity: 0,
  willChange: "transform, opacity",
  transition: `transform ${motion.duration.base} ${motion.ease.out}, opacity ${motion.duration.base} ${motion.ease.out}, border-color ${motion.duration.fast} ${motion.ease.standard}, color ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&[data-state=pulling]": {
      transition: `border-color ${motion.duration.fast} ${motion.ease.standard}, color ${motion.duration.fast} ${motion.ease.standard}`,
      transform: "translate(-50%, calc(-48px + var(--pull-y, 0px)))",
      opacity: "var(--pull-o, 0)",
    },
    "&[data-ready=yes]": {
      color: color.text,
      borderColor: color.accent,
    },
    "&[data-state=refreshing]": {
      transform: "translate(-50%, 16px)",
      opacity: 1,
      color: color.text,
    },
    "&[data-state=peeking]": {
      transition: "none",
      animation: `${peekBounce} 1.35s ${motion.ease.out} forwards`,
      "@media": {
        "(prefers-reduced-motion: reduce)": {
          animation: "none",
        },
      },
    },
  },
});

globalStyle(`${indicator} > svg`, {
  width: icon.lg,
  height: icon.lg,
  willChange: "transform",
});

globalStyle(`${indicator}[data-state=pulling] > svg`, {
  transform: "rotate(var(--pull-deg, 0deg))",
});

globalStyle(`${indicator}[data-state=refreshing] > svg`, {
  animation: `${spin} 0.8s linear infinite`,
});

globalStyle(`${indicator}[data-state=peeking] > svg`, {
  animation: `${peekTurn} 1.35s ${motion.ease.out} forwards`,
  "@media": {
    "(prefers-reduced-motion: reduce)": {
      animation: "none",
    },
  },
});
