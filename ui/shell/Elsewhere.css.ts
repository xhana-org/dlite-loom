import { style } from "@vanilla-extract/css";
import { backdropBlur } from "../shared/tokens/glass";
import { tint } from "../shared/tokens/color";
import { vars } from "../shared/tokens/theme.css";

const { color, font, radius, size, space, stroke, zIndex } = vars;

export const veil = style({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.banner,
  display: "grid",
  placeItems: "center",
  padding: space[4],
  background: tint(color.bg, 45),
  ...backdropBlur(vars.glass.blur.veil),
});

export const card = style({
  display: "grid",
  justifyItems: "center",
  gap: space[4],
  padding: space[5],
  borderRadius: radius.lg,
  border: `${stroke[1]} solid ${color.border}`,
  background: color.surface,
  color: color.text,
});

export const text = style({ margin: 0, fontSize: font.size.sm });

export const button = style({
  minHeight: size[10],
  padding: `0 ${space[5]}`,
  border: 0,
  borderRadius: radius.full,
  background: color.text,
  color: color.bg,
  font: "inherit",
  cursor: "pointer",
});
