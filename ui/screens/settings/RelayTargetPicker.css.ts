import { style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, radius, space, stroke, size } = vars;

export const label = style({ color: color.textMuted });
export const account = style({
  flex: 1,
  minWidth: 0,
  minHeight: size[9],
  padding: `0 ${space[2]}`,
  background: color.surface,
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.lg,
  font: "inherit",
});
export const action = style({
  minHeight: size[9],
  padding: `0 ${space[2.5]}`,
  background: "transparent",
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.lg,
  font: "inherit",
  fontSize: font.size.sm,
  cursor: "pointer",
  selectors: { "&:disabled": { opacity: 0.5, cursor: "default" } },
});
