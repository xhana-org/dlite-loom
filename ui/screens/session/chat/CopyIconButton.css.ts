import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, stroke, space } = vars;

const copiedJump = keyframes({
  "0%": { opacity: 0, transform: "translateY(-5px)" },
  "40%": { opacity: 1, transform: "translateY(2px)" },
  "70%": { opacity: 1, transform: "translateY(-1.5px)" },
  "100%": { opacity: 1, transform: "translateY(0)" },
});

export const copiedWave = style({
  display: "inline-flex",
  alignItems: "center",
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  lineHeight: 1,
});

export const copiedChar = style({
  display: "inline-block",
  animation: `${copiedJump} 420ms cubic-bezier(0.22, 1, 0.36, 1) both`,
  selectors: {
    "&:nth-child(2)": { animationDelay: "45ms" },
    "&:nth-child(3)": { animationDelay: "90ms" },
    "&:nth-child(4)": { animationDelay: "135ms" },
    "&:nth-child(5)": { animationDelay: "180ms" },
    "&:nth-child(6)": { animationDelay: "225ms" },
  },
});

export const iconAction = style({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1],
  padding: `${space[1.5]} ${space[2.5]}`,
  borderRadius: radius.full,
  border: `${stroke[1]} solid transparent`,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  userSelect: "none",
  transition: `color ${motion.duration.fast} ${motion.ease.standard}, background-color ${motion.duration.fast} ${motion.ease.standard}, border-color ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&:enabled:hover, &:enabled:focus-visible": {
      color: color.text,
      background: color.hover,
    },
    "&[data-cancel=yes]": {
      color: color.danger,
      background: tint(color.danger, 10),
      borderColor: tint(color.danger, 30),
    },
    "&[data-cancel=yes]:enabled:hover, &[data-cancel=yes]:enabled:focus-visible": {
      color: color.danger,
      background: tint(color.danger, 18),
      borderColor: tint(color.danger, 45),
    },
    "&[data-inverted=yes]": {
      background: color.accent,
      color: color.bg,
      borderColor: color.accent,
    },
    "&[data-inverted=yes]:enabled:hover, &[data-inverted=yes]:enabled:focus-visible": {
      background: color.accent,
      color: color.bg,
      borderColor: color.accent,
      opacity: 0.9,
    },
    "&[data-copied=yes]:not([data-inverted=yes])": {
      color: color.accent,
    },
    "&:disabled": {
      opacity: 0.35,
      cursor: "default",
    },
  },
});
globalStyle(`${iconAction} > svg`, { width: icon.sm, height: icon.sm, flexShrink: 0 });
