import { style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { vars } from "../tokens/theme.css";

const { color, font, icon: iconSize, motion, radius, size, space } = vars;

export const form = style({ display: "grid", gap: space[3], width: "100%" });

const pill = {
  minHeight: size[10],
  border: 0,
  borderRadius: radius.full,
  font: "inherit",
  cursor: "pointer",
  transition: `opacity ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&:hover": { opacity: 0.9 },
    "&:active": { opacity: 0.8 },
  },
} as const;

export const scan = style({
  ...pill,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: space[2],
  background: color.text,
  color: color.bg,
  fontWeight: font.weight.semibold,
});

export const go = style({ ...pill, background: "transparent", color: color.text });

export const field = style({
  boxSizing: "border-box",
  width: "100%",
  minHeight: size[10],
  display: "flex",
  alignItems: "center",
  gap: space[1],
  padding: `0 ${space[1]} 0 ${space[4]}`,
  borderRadius: radius.full,
  background: tint(color.surfaceLight, 60),
  transition: `background ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&:focus-within": { background: tint(color.raised, 70) },
  },
});

export const input = style({
  flex: 1,
  minWidth: 0,
  minHeight: size[10],
  padding: 0,
  border: 0,
  background: "transparent",
  color: color.text,
  fontFamily: "inherit",
  // Smaller text makes iOS zoom the page in.
  fontSize: font.size.base,
  selectors: {
    "&:focus": { outline: "none" },
    "&::placeholder": { color: color.textMuted },
  },
});

export const paste = style({
  flexShrink: 0,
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

export const submit = style({
  flexShrink: 0,
  width: size[8],
  height: size[8],
  padding: 0,
  border: 0,
  borderRadius: radius.full,
  background: color.text,
  color: color.bg,
  display: "grid",
  placeItems: "center",
  cursor: "pointer",
  transition: `opacity ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&:hover": { opacity: 0.9 },
    "&:active": { opacity: 0.8 },
    "&:disabled": { opacity: 0.3, cursor: "default" },
  },
});

export const icon = style({
  width: iconSize.md,
  height: iconSize.md,
  display: "block",
  flexShrink: 0,
});

export const wrong = style({
  margin: 0,
  fontSize: font.size.xs,
  color: color.danger,
  textAlign: "center",
  wordBreak: "keep-all",
  selectors: { "&:empty": { display: "none" } },
});
