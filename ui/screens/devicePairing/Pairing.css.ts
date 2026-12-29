import { keyframes, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { vars } from "../../shared/tokens/theme.css";

const { color, container, font, icon: iconSize, motion, radius, size, space, stroke } = vars;
const cardBg = tint(color.surfaceLight, 60);
const inputBg = tint(color.raised, 65);
const cardMinHeight = `calc(${size[12]} * 3 + ${space[4]})`;

export const page = style({
  boxSizing: "border-box",
  width: `min(100%, ${container.sm})`,
  height: "100%",
  margin: "0 auto",
  padding: `max(${space[6]}, env(safe-area-inset-top)) ${space[5]} max(${space[6]}, env(safe-area-inset-bottom))`,
  display: "grid",
  alignContent: "safe center",
  justifyItems: "center",
  gap: space[2.5],
  overflowY: "auto",
  textAlign: "center",
  wordBreak: "keep-all",
});

export const head = style({
  boxSizing: "border-box",
  width: "100%",
  padding: `0 ${space[3]}`,
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: space[3],
});

export const brand = style({
  display: "inline-flex",
  alignItems: "center",
  gap: 0,
  flexShrink: 0,
});

export const icon = style({
  width: size[7],
  height: size[7],
  borderRadius: radius.md,
  display: "block",
  flexShrink: 0,
});

export const brandName = style({
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  letterSpacing: "-0.02em",
  color: color.textMuted,
});

export const title = style({
  margin: 0,
  fontSize: `calc(${font.size.base} * 1.15)`,
  fontWeight: font.weight.semibold,
  letterSpacing: "-0.02em",
  lineHeight: 1.3,
  color: color.text,
  textAlign: "start",
});

export const danger = style({
  boxSizing: "border-box",
  width: "100%",
  margin: 0,
  padding: `${space[3]} ${space[4]}`,
  borderRadius: radius.xl,
  background: tint(color.danger, 12),
  color: color.danger,
  fontSize: font.size.xs,
  lineHeight: 1.5,
});

export const card = style({
  boxSizing: "border-box",
  width: "100%",
  minHeight: cardMinHeight,
  borderRadius: radius["2xl"],
  background: cardBg,
  overflow: "hidden",
  textAlign: "start",
});

export const section = style({
  display: "grid",
  gap: space[3],
  padding: space[4],
});

export const divider = style({
  width: "50%",
  height: stroke[1],
  margin: "0 auto",
  borderRadius: radius.full,
  background: tint(color.border, 70),
});

export const hint = style({
  margin: 0,
  fontSize: font.size.xs,
  color: color.textMuted,
  lineHeight: 1.5,
});

export const field = style({
  display: "grid",
  gap: space[1.5],
});

export const fieldLabel = style({
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  color: color.textMuted,
});

export const input = style({
  boxSizing: "border-box",
  width: "100%",
  minHeight: size[12],
  padding: `0 ${space[3.5]}`,
  border: 0,
  borderRadius: radius.xl,
  background: inputBg,
  color: color.text,
  fontFamily: "inherit",
  fontSize: font.size.base,
  transition: `background ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&:focus": {
      outline: "none",
      background: color.surface,
    },
  },
});

export const code = style({
  letterSpacing: "0.4em",
  textAlign: "center",
  fontVariantNumeric: "tabular-nums",
  fontSize: `calc(${font.size.base} * 1.4)`,
});

export const primary = style({
  width: "100%",
  minHeight: size[10],
  marginTop: space[1],
  border: 0,
  borderRadius: radius.xl,
  background: color.text,
  color: color.bg,
  font: "inherit",
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  cursor: "pointer",
  transition: `opacity ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&:hover": { opacity: 0.9 },
    "&:active": { opacity: 0.8 },
    "&:disabled": { opacity: 0.45, cursor: "default" },
  },
});

export const waitCard = style({
  position: "relative",
  boxSizing: "border-box",
  width: "100%",
  minHeight: cardMinHeight,
  display: "grid",
  alignContent: "center",
  justifyItems: "center",
  gap: space[3],
  padding: `${space[4]} ${space[4]}`,
  borderRadius: radius["2xl"],
  background: cardBg,
  overflow: "hidden",
});

export const close = style({
  position: "absolute",
  top: space[3],
  right: space[3],
  width: size[8],
  height: size[8],
  padding: 0,
  border: 0,
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  display: "grid",
  placeItems: "center",
  cursor: "pointer",
  transition: `background ${motion.duration.fast} ${motion.ease.standard}, color ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&:hover": { background: tint(color.text, 8), color: color.text },
    "&:active": { background: tint(color.text, 14) },
  },
});

export const closeIcon = style({
  width: iconSize.md,
  height: iconSize.md,
  display: "block",
});

const still = { "@media": { "(prefers-reduced-motion: reduce)": { animation: "none" } } } as const;

const ripple = keyframes({
  "0%": { transform: "scale(0.85)", opacity: 0.4 },
  "100%": { transform: "scale(1.55)", opacity: 0 },
});

const breathe = keyframes({
  "0%, 100%": { transform: "scale(1)" },
  "50%": { transform: "scale(1.04)" },
});

const textSweep = keyframes({
  "0%": { backgroundPosition: "100% 0" },
  "55%, 100%": { backgroundPosition: "0% 0" },
});

export const radar = style({
  position: "relative",
  width: size[10],
  height: size[10],
  display: "grid",
  placeItems: "center",
});

const ringBase = {
  position: "absolute" as const,
  inset: 0,
  borderRadius: radius.full,
  background: tint(color.accent, 20),
  pointerEvents: "none" as const,
  animation: `${ripple} 2.4s ${motion.ease.out} infinite`,
  ...still,
};

export const ring = style(ringBase);
export const ringDelay = style({ ...ringBase, animationDelay: "1.2s" });

export const orb = style({
  position: "relative",
  width: size[10],
  height: size[10],
  borderRadius: radius.full,
  background: tint(color.accent, 14),
  display: "grid",
  placeItems: "center",
  animation: `${breathe} 2.4s ${motion.ease.inOut} infinite`,
  ...still,
});

export const waitIcon = style({
  width: iconSize.lg,
  height: iconSize.lg,
  color: color.accent,
  display: "block",
});

export const waitCopy = style({
  display: "grid",
  gap: space[1],
  justifyItems: "center",
});

export const waitText = style({
  margin: 0,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  color: color.text,
  lineHeight: 1.4,
});

export const waitSub = style({
  margin: 0,
  fontSize: font.size.xs,
  lineHeight: 1.5,
  color: "transparent",
  backgroundImage: `linear-gradient(110deg, ${color.textMuted} 42%, ${color.text} 50%, ${color.textMuted} 58%)`,
  backgroundSize: "260% 100%",
  backgroundRepeat: "no-repeat",
  backgroundClip: "text",
  WebkitBackgroundClip: "text",
  WebkitTextFillColor: "transparent",
  animation: `${textSweep} 3.2s ${motion.ease.inOut} infinite`,
  "@media": {
    "(prefers-reduced-motion: reduce)": {
      animation: "none",
      backgroundImage: "none",
      color: color.textMuted,
      WebkitTextFillColor: color.textMuted,
    },
  },
});
