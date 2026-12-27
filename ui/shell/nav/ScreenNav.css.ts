import { globalStyle, style } from "@vanilla-extract/css";
import { layout } from "../layout.css";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, radius, size, space, stroke } = vars;

export const group = style({
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: space[2.5],
  width: "100%",
  minWidth: 0,
  paddingInline: space[2],
});

export const fx = style({
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  color: color.text,
  pointerEvents: "none",
});

export const sep = style({
  width: stroke[1],
  height: size[3.5],
  flexShrink: 0,
  background: color.border,
});

export const tab = style({});

globalStyle(`${layout} ${group} button.${tab}`, {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  height: size[8],
  padding: 0,
  borderRadius: radius.sm,
  background: "transparent",
  borderColor: "transparent",
  color: color.textMuted,
  fontSize: `calc(${font.size.base} * 1.125)`,
  fontWeight: font.weight.normal,
  WebkitTextStroke: "0px transparent",
  transition: "color 200ms cubic-bezier(0.16, 1, 0.3, 1), -webkit-text-stroke 200ms cubic-bezier(0.16, 1, 0.3, 1)",
});

globalStyle(`${layout} ${group} button.${tab}:hover:enabled`, {
  background: "transparent",
  color: color.text,
});

globalStyle(`${layout} ${group} button.${tab}[aria-pressed=true]`, {
  background: "transparent",
  color: color.text,
  WebkitTextStroke: "0.7px currentColor",
});
