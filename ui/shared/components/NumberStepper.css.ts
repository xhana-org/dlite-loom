import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { responsive } from "../tokens/responsive";
import { vars } from "../tokens/theme.css";

const { color, font, motion, radius, size, space } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const stepper = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[0.5],
  flex: "0 0 auto",
  height: size[8],
  paddingInline: space[0.5],
  borderRadius: radius.sm,
  background: "transparent",
  color: color.text,
  userSelect: "none",
  outline: "none",
  transition: `background ${ease}`,
  selectors: {
    "&:hover:not([aria-disabled=true])": {
      background: tint(color.text, 4),
    },
    "&:focus-within:not([aria-disabled=true])": {
      background: tint(color.text, 5),
    },
    "&[data-invalid]": {
      background: tint(color.danger, 10),
    },
    "&[aria-disabled=true]": {
      opacity: 0.4,
      pointerEvents: "none",
    },
  },
  "@media": {
    [responsive.touch]: { height: size[9] },
    [responsive.compact]: { height: size[9] },
  },
});

export const chevron = style({
  display: "grid",
  placeItems: "center",
  width: size[6.5],
  height: size[6.5],
  flexShrink: 0,
  padding: 0,
  margin: 0,
  border: "none",
  borderRadius: radius.sm,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  touchAction: "none",
  outline: "none",
  transition: `background ${ease}, color ${ease}, opacity ${ease}`,
  selectors: {
    "&:hover:enabled": {
      background: tint(color.text, 8),
      color: color.text,
    },
    "&:active:enabled, &[data-holding]": {
      background: tint(color.text, 10),
      color: color.accent,
    },
    "&:disabled": {
      opacity: 0.25,
      cursor: "default",
    },
  },
  "@media": {
    [responsive.touch]: { width: size[8], height: size[8] },
    [responsive.compact]: { width: size[7], height: size[8] },
  },
});

globalStyle(`${chevron} > svg.lucide`, {
  width: vars.icon.md,
  height: vars.icon.md,
});

export const field = style({
  position: "relative",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minWidth: `calc(${size[12]} * 1.6)`,
  height: "100%",
  paddingInline: space[2],
  cursor: "text",
  "@media": {
    [responsive.compact]: {
      minWidth: size[12],
      paddingInline: space[1],
    },
  },
});

export const display = style({
  display: "inline-flex",
  alignItems: "baseline",
  justifyContent: "center",
  gap: space[0.5],
  whiteSpace: "nowrap",
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  fontVariantNumeric: "tabular-nums",
  color: color.text,
});

export const unit = style({
  fontSize: "0.85em",
  fontWeight: font.weight.medium,
  color: color.textMuted,
});

export const rangeError = style({
  whiteSpace: "nowrap",
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  fontVariantNumeric: "tabular-nums",
  color: color.danger,
});

export const input = style({
  width: "100%",
  minWidth: `calc(${size[12]} * 1.4)`,
  maxWidth: `calc(${size[12]} * 2.4)`,
  height: "100%",
  padding: 0,
  margin: 0,
  border: "none",
  borderRadius: 0,
  background: "transparent",
  color: color.text,
  font: "inherit",
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  fontVariantNumeric: "tabular-nums",
  textAlign: "center",
  outline: "none",
  selectors: {
    "&::placeholder": {
      color: color.textMuted,
      fontWeight: font.weight.normal,
    },
  },
});

globalStyle(`${stepper} input.${input}`, {
  border: "none",
  background: "transparent",
  padding: 0,
  outline: "none",
});
