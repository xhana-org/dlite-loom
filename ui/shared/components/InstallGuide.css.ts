import { keyframes, style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { vars } from "../tokens/theme.css";

const { color, container, font, icon: iconSize, motion, radius, size, space, stroke } = vars;
const still = { "@media": { "(prefers-reduced-motion: reduce)": { animation: "none" } } } as const;

export const page = style({
  boxSizing: "border-box",
  width: `min(100%, ${container.sm})`,
  height: "100%",
  margin: "0 auto",
  padding: `max(${space[6]}, env(safe-area-inset-top)) ${space[5]} max(${space[6]}, env(safe-area-inset-bottom))`,
  display: "grid",
  alignContent: "safe center",
  justifyItems: "center",
  gap: space[5],
  overflowY: "auto",
  textAlign: "center",
  wordBreak: "keep-all",
});

export const brand = style({
  display: "inline-flex",
  alignItems: "center",
  gap: 0,
});

export const icon = style({
  width: size[9],
  height: size[9],
  borderRadius: radius.lg,
  display: "block",
  flexShrink: 0,
});

export const brandName = style({
  fontSize: font.size.base,
  fontWeight: font.weight.semibold,
  letterSpacing: "-0.02em",
  color: color.text,
});

export const head = style({
  display: "grid",
  gap: space[1],
  justifyItems: "center",
});

export const title = style({
  margin: 0,
  fontSize: `calc(${font.size.base} * 1.2)`,
  fontWeight: font.weight.semibold,
  letterSpacing: "-0.02em",
  lineHeight: 1.3,
  color: color.text,
});

const textSweep = keyframes({
  "0%": { backgroundPosition: "100% 0" },
  "55%, 100%": { backgroundPosition: "0% 0" },
});

export const subtitle = style({
  margin: 0,
  fontSize: font.size.xs,
  color: "transparent",
  letterSpacing: "0.01em",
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

export const how = style({
  display: "grid",
  gap: space[3],
  width: "100%",
});

export const install = style({
  width: "100%",
  minHeight: size[12],
  border: 0,
  borderRadius: radius.full,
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
  },
});

export const fold = style({ width: "100%" });

export const more = style({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minHeight: size[9],
  padding: `0 ${space[3]}`,
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  listStyle: "none",
  transition: `color ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&::-webkit-details-marker": { display: "none" },
    "&:hover": { color: color.text },
    "[open] > &": { marginBottom: space[2.5], color: color.text },
  },
});

export const already = style([more, { textDecoration: "underline", textUnderlineOffset: "3px" }]);

export const steps = style({
  margin: 0,
  padding: 0,
  listStyle: "none",
  counterReset: "step",
  textAlign: "start",
  borderRadius: radius["2xl"],
  background: tint(color.surfaceLight, 60),
  overflow: "hidden",
});

export const step = style({
  position: "relative",
  display: "grid",
  gridTemplateColumns: `${size[6.5]} 1fr`,
  alignItems: "center",
  gap: space[3.5],
  padding: `${space[4]} ${space[4]}`,
  fontSize: font.size.sm,
  lineHeight: 1.5,
  color: color.textMuted,
  counterIncrement: "step",
  selectors: {
    "& + &::after": {
      content: '""',
      position: "absolute",
      top: 0,
      left: "50%",
      transform: "translateX(-50%)",
      width: "50%",
      height: stroke[1],
      borderRadius: radius.full,
      background: tint(color.border, 70),
    },
  },
  "::before": {
    content: "counter(step)",
    display: "grid",
    placeItems: "center",
    width: size[6.5],
    height: size[6.5],
    borderRadius: radius.md,
    background: tint(color.accent, 14),
    color: color.accent,
    fontSize: font.size.xs,
    fontWeight: font.weight.semibold,
  },
});

export const stepBody = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: space[1.5],
});

export const text = style({
  color: color.textMuted,
});

export const label = style({
  color: color.text,
  fontWeight: font.weight.medium,
});

export const key = style({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: size[7],
  height: size[7],
  borderRadius: radius.md,
  background: tint(color.raised, 65),
  color: color.text,
  flexShrink: 0,
});

export const glyph = style({
  width: iconSize.md,
  height: iconSize.md,
  display: "block",
  flexShrink: 0,
  overflow: "visible",
});

const arrowUp = keyframes({
  "0%, 55%, 100%": { transform: "translateY(0)" },
  "72%": { transform: "translateY(-2.2px)" },
  "84%": { transform: "translateY(0.4px)" },
});

const arrowDown = keyframes({
  "0%, 55%, 100%": { transform: "translateY(0)" },
  "72%": { transform: "translateY(2.2px)" },
  "84%": { transform: "translateY(-0.4px)" },
});

const plusPop = keyframes({
  "0%, 60%": { transform: "rotate(0deg) scale(1)" },
  "78%": { transform: "rotate(90deg) scale(1.1)" },
  "90%, 100%": { transform: "rotate(90deg) scale(1)" },
});

const dotPulse = keyframes({
  "0%, 55%, 100%": { opacity: 0.45, transform: "scale(0.9)" },
  "70%": { opacity: 1, transform: "scale(1.35)" },
  "85%": { opacity: 0.45, transform: "scale(0.9)" },
});

export const animUp = style({
  animation: `${arrowUp} 2.6s ${motion.ease.out} infinite`,
  ...still,
});

export const animDown = style({
  animation: `${arrowDown} 2.6s ${motion.ease.out} infinite`,
  ...still,
});

export const animPlus = style({
  transformOrigin: "12px 12px",
  animation: `${plusPop} 3s ${motion.ease.out} infinite`,
  ...still,
});

const dotBase = {
  transformBox: "fill-box" as const,
  transformOrigin: "center",
  animation: `${dotPulse} 2.4s ${motion.ease.inOut} infinite`,
  ...still,
};
export const animDot1 = style({ ...dotBase, animationDelay: "0s" });
export const animDot2 = style({ ...dotBase, animationDelay: "0.18s" });
export const animDot3 = style({ ...dotBase, animationDelay: "0.36s" });

export const sep = style({
  width: iconSize.sm,
  height: iconSize.sm,
  color: color.textMuted,
  opacity: 0.7,
  display: "block",
  flexShrink: 0,
});

export const done = style({
  margin: `${space[1]} 0 0`,
  fontSize: font.size.base,
  fontWeight: font.weight.semibold,
  color: color.text,
  lineHeight: 1.5,
});

export const hint = style({
  margin: 0,
  fontSize: font.size.xs,
  color: color.textMuted,
  lineHeight: 1.5,
});
