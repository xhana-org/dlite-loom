import { globalStyle, style } from "@vanilla-extract/css";
import { vars as v } from "../../shared/tokens/theme.css";

const c = v.color,
  p = v.space;
export const layout = style({
  display: "grid",
  height: "100%",
  gridTemplateColumns: "minmax(0,1fr) clamp(316px,28vw,400px)",
  gridTemplateRows: "auto minmax(0,54fr) minmax(0,46fr)",
  gap: 1,
  background: c.border,
});
const area = style({
  background: c.bg,
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  minWidth: 0,
  overflow: "hidden",
});
export const header = style([area, { gridArea: "1/1/2/3" }]);
export const graph = style([area, { gridArea: "2/1" }]);
export const editor = style([area, { gridArea: "3/1" }]);
export const side = style([
  area,
  {
    gridArea: "2/2/4/3",
    background: c.surface,
    overflowY: "auto",
    scrollbarGutter: "stable",
  },
]);
export const bar = style({
  display: "flex",
  alignItems: "center",
  gap: p.sm,
  padding: p.md,
  flexWrap: "wrap",
  background: c.surface,
  borderBottom: `1px solid ${c.border}`,
});
export const grow = style({
  flex: 1,
  minWidth: 0,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
});
export const muted = style({ color: c.textMuted, fontSize: v.font.size.sm });
globalStyle(`${layout} :is(button,input,select,textarea)`, {
  font: "inherit",
  color: c.text,
  background: c.bg,
  border: `1px solid ${c.border}`,
  padding: p.sm,
  borderRadius: v.radius.sm,
  minWidth: 0,
});
globalStyle(`${layout} button`, {
  background: c.raised,
  cursor: "pointer",
  fontSize: v.font.size.sm,
  whiteSpace: "nowrap",
});
globalStyle(`${layout} button:hover:enabled`, { borderColor: c.accent });
globalStyle(`${layout} button:disabled`, { cursor: "default", opacity: 0.4 });
globalStyle(`${layout} button[aria-pressed=true]`, {
  background: c.selected,
  borderColor: c.accent,
  color: c.accent,
});
globalStyle(`${layout} :focus-visible`, {
  outline: `2px solid ${c.accent}`,
  outlineOffset: -2,
});
globalStyle(`${layout} *`, {
  scrollbarColor: `${c.border} transparent`,
  scrollbarWidth: "thin",
});
