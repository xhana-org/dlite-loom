import { style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, radius, stroke, space, zIndex } = vars;

export const session = style({
  position: "relative",
  minWidth: 0,
  height: "100%",
  display: "flex",
  flexDirection: "column",
  padding: `0 clamp(${space[3.5]}, 3vw, ${space[14]})`,
});

export const output = style({
  position: "relative",
  flex: 1,
  minHeight: 0,
  overflow: "clip",
});

// Shown while files are dragged over the tab; never takes the pointer.
export const dropHint = style({
  position: "absolute",
  inset: 0,
  zIndex: zIndex.above,
  display: "grid",
  placeItems: "center",
  pointerEvents: "none",
  borderRadius: radius.xl,
  border: stroke[2] + " dashed " + color.accent,
  color: color.text,
  fontSize: font.size.sm,
  background: tint(color.bg, 72),
});
