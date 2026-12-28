import { style } from "@vanilla-extract/css";
import { splashBackground } from "../tokens/startup";
import { vars } from "../tokens/theme.css";

const { color, font, radius, size, space } = vars;

export const box = style({
  boxSizing: "border-box",
  width: "100dvw",
  height: "100dvh",
  maxWidth: "none",
  maxHeight: "none",
  margin: 0,
  padding: 0,
  border: 0,
  background: splashBackground,
  color: "white",
  fontFamily: font.family.ui,
  fontSize: font.size.sm,
});
export const video = style({ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" });
export const foot = style({
  position: "absolute",
  insetInline: 0,
  bottom: 0,
  display: "grid",
  justifyItems: "center",
  gap: space[3],
  padding: `${space[6]} ${space[5]} max(${space[6]}, env(safe-area-inset-bottom))`,
  background: "linear-gradient(transparent, rgb(0 0 0 / 0.72))",
  textAlign: "center",
  wordBreak: "keep-all",
});
export const words = style({ margin: 0 });
export const close = style({
  minHeight: size[10],
  padding: `0 ${space[6]}`,
  border: 0,
  borderRadius: radius.full,
  background: color.raised,
  color: color.text,
  font: "inherit",
  cursor: "pointer",
});
