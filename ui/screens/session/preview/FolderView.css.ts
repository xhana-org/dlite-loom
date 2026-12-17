import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, size, space } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const frame = style({
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  paddingTop: space[2],
});

export const pager = style({
  display: "flex",
  justifyContent: "center",
  gap: space[2],
  paddingTop: space[3],
});

export const step = style({});
globalStyle(`button.${step}${step}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  height: size[8],
  padding: `0 ${space[3]}`,
  border: "none",
  borderRadius: radius.full,
  background: tint(color.text, 6),
  color: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  transition: `background ${ease}, opacity ${ease}`,
});
globalStyle(`button.${step}${step}:hover:enabled`, { background: color.selected });
globalStyle(`button.${step}${step}:disabled`, { opacity: 0.35, cursor: "default" });
globalStyle(`button.${step}${step} > svg`, { width: icon.sm, height: icon.sm });
