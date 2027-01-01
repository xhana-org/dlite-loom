import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { vars } from "../tokens/theme.css";

const { color, font, icon, motion, radius, size, space } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const bar = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  flexShrink: 0,
  padding: `${space[1]} ${space[1.5]}`,
  borderRadius: radius.lg,
  background: color.surface,
});

export const up = style({});
globalStyle(`button.${up}${up}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[8],
  height: size[8],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}, opacity ${ease}`,
});
globalStyle(`button.${up}${up}:hover:enabled`, { background: tint(color.text, 8), color: color.text });
globalStyle(`button.${up}${up}:disabled`, { opacity: 0.35, cursor: "default" });
globalStyle(`button.${up}${up}[aria-label] > svg.lucide`, { width: icon.md, height: icon.md });

export const crumbs = style({
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  flex: 1,
  minWidth: 0,
  overflowX: "auto",
  scrollbarWidth: "none",
});

export const sep = style({
  width: icon.sm,
  height: icon.sm,
  flexShrink: 0,
  color: color.textMuted,
  opacity: 0.6,
});

export const crumb = style({});
globalStyle(`button.${crumb}${crumb}`, {
  flexShrink: 0,
  height: size[7],
  padding: `0 ${space[2]}`,
  border: "none",
  borderRadius: radius.md,
  background: "transparent",
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${crumb}${crumb}:hover:enabled`, { background: tint(color.text, 8), color: color.text });
globalStyle(`button.${crumb}${crumb}[data-current=yes]`, {
  color: color.text,
  fontWeight: font.weight.semibold,
  cursor: "default",
});
