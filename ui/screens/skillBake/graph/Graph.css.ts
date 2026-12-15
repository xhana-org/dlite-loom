export { bar, grow, muted } from "../workspaceParts.css";
import { style, globalStyle } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";
import { bar } from "../workspaceParts.css";

const { color, font, space, motion, icon, radius } = vars;

// 툴바 버튼: 배경·테두리 없는 글자 버튼 — 올리면 글자만 밝아진다.
export const tool = style({});
globalStyle(`${bar} > button.${tool}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  background: "transparent",
  border: "none",
  borderRadius: radius.sm,
  padding: `${space[1]} ${space[1.5]}`,
  color: color.textMuted,
  fontWeight: font.weight.medium,
  transition: `color ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`${bar} > button.${tool}:hover:enabled, ${bar} > button.${tool}[aria-pressed=true]`, {
  background: "transparent",
  color: color.text,
});
globalStyle(`${bar} > button.${tool} > svg`, {
  width: icon.sm,
  height: icon.sm,
  flexShrink: 0,
  pointerEvents: "none",
});
export const brand = style({
  fontSize: font.size.base,
  letterSpacing: "-0.04em",
});
export const canvas = style({
  flex: 1,
  minHeight: 0,
  overflow: "hidden",
  scrollbarGutter: "stable",
  backgroundImage: `radial-gradient(${color.border} 1px,transparent 1px)`,
  backgroundSize: "20px 20px",
});
export const svg = style({
  display: "block",
  minWidth: "100%",
  minHeight: "100%",
  touchAction: "none",
  userSelect: "none",
});
export const status = style({ padding: `${space[2]} ${space[3]}` });
export const wire = style({
  cursor: "pointer",
  fill: "none",
  color: color.textMuted,
  selectors: {
    "&[data-active=true], &:hover": { color: color.accent },
  },
});
export const draft = style({
  pointerEvents: "none",
  stroke: color.accent,
  strokeWidth: 1,
  strokeDasharray: "5 4",
});

// Drop-target ports: grey outlined rings, the snapped one in the accent colour.
export const ports = style({
  pointerEvents: "none",
  fill: color.surface,
  stroke: color.textMuted,
  strokeWidth: 1.5,
});
globalStyle(ports + " circle[data-snap=true]", {
  fill: color.accent,
  stroke: color.accent,
  strokeWidth: 1,
});

export const area = style({
  pointerEvents: "none",
  fill: `rgb(from ${color.accent} r g b / 0.08)`,
  stroke: color.accent,
  strokeWidth: 1,
  strokeDasharray: "4 3",
});
// Hidden and click-through until their arrow is hovered or selected.
export const handles = style({
  color: color.accent,
  cursor: "grab",
  opacity: 0,
  pointerEvents: "none",
  transition: `opacity ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: { "&[data-active=true]": { opacity: 1, pointerEvents: "auto" } },
});
export const handleHit = style({ fill: "transparent", stroke: "none" });
export const handle = style({
  fill: color.surface,
  stroke: "currentColor",
  strokeWidth: 2,
  pointerEvents: "none",
});
