import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";

const { space, radius, color, font, icon, size, motion } = vars;

export const trigger = style({});
globalStyle(`button.${trigger}${trigger}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  maxWidth: "100%",
  minWidth: 0,
  height: size[8],
  padding: `0 ${space[2]}`,
  border: "none",
  borderRadius: radius.lg,
  background: "transparent",
  color: color.textMuted,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  textAlign: "left",
  cursor: "pointer",
  transition: `background ${motion.duration.fast} ${motion.ease.standard}, color ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`button.${trigger}${trigger}:hover:enabled`, {
  background: tint(color.text, 5),
  color: color.text,
});

export const led = style({
  display: "none",
  "@media": { [responsive.compact]: { display: "contents" } },
});

export const name = style({
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const chevron = style({
  width: icon.sm,
  height: icon.sm,
  flexShrink: 0,
  opacity: 0.7,
});

export const inlineInput = style({
  width: "100%",
  minWidth: "6rem",
  height: size[8],
  padding: `0 ${space[2]}`,
  borderRadius: radius.lg,
  background: color.bg,
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
});
