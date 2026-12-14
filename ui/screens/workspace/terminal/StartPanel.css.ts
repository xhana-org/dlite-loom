import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, space, stroke, shadow, size } = vars;
export const panel = style({
  width: "100%",
  display: "grid",
  gap: space[2.5],
  padding: space[3],
  background: color.surface,
  borderRadius: radius["3xl"],
  border: `${stroke[1]} solid ${color.line}`,
  boxShadow: shadow.float,
  color: color.text,
  fontSize: font.size.sm,
});
export const row = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: space[2],
  minWidth: 0,
});
export const muted = style({ color: color.textMuted, fontSize: font.size.xs });
export const model = style({});
globalStyle(`${panel} ${model}`, {
  flex: "1 1 12em",
  minWidth: 0,
  minHeight: size[10],
  padding: `${space[1.5]} ${space[3]}`,
  background: color.bg,
  color: color.text,
  border: 0,
  borderRadius: radius.full,
  textAlign: "start",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontWeight: font.weight.normal,
});
globalStyle(`${panel} ${model}:enabled:hover`, { background: color.hover, color: color.text });
export const start = style({});
globalStyle(`${panel} ${start}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  minHeight: size[10],
  padding: `${space[1.5]} ${space[4]}`,
  background: color.accent,
  color: color.ink,
  border: 0,
  borderRadius: radius.full,
  fontWeight: font.weight.semibold,
});
globalStyle(`${panel} ${start}:enabled:hover`, { background: color.accent, color: color.ink, filter: "brightness(1.08)" });
globalStyle(`${panel} button:disabled`, { opacity: 0.5 });
globalStyle(`${row} > svg`, { color: color.textMuted, flex: "none" });
export const project = style({});
globalStyle(`${panel} ${project}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  minWidth: 0,
  maxWidth: "40%",
  padding: `${space[1]} ${space[2]}`,
  background: "transparent",
  color: color.text,
  border: 0,
  borderRadius: radius.full,
  fontWeight: font.weight.medium,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});
globalStyle(`${panel} button${project}:enabled:hover`, { background: color.hover, color: color.text });
globalStyle(`${project} svg`, { flex: "none", color: color.textMuted });
// The project's folder icon and the branch icon share one size, between the button icon and lucide's default.
globalStyle(`${panel} ${project} > svg.lucide, ${panel} ${row} > svg.lucide`, {
  width: size[4.5],
  height: size[4.5],
});
