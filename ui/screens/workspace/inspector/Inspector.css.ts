import { style, globalStyle } from "@vanilla-extract/css";
import { vars as v } from "../../../shared/tokens/theme.css";
import { bar } from "../Workspace.css";
const p = v.space;
export const section = style({
  display: "grid",
  gridTemplateColumns: "minmax(0,1fr)",
  gap: p.md,
  padding: p.md,
  borderBottom: `1px solid ${v.color.border}`,
});
export const row = style({ display: "flex", alignItems: "center", gap: p.xs });
export const item = style({
  display: "grid",
  gap: p.xs,
  gridTemplateColumns: "minmax(0,1fr)",
  fontSize: v.font.size.sm,
});
globalStyle(`${section} label`, {
  display: "grid",
  gap: p.xs,
  color: v.color.textMuted,
  fontSize: v.font.size.sm,
});
globalStyle(`${section} button`, {
  overflow: "hidden",
  textOverflow: "ellipsis",
});
globalStyle(`${row} button`, { padding: `${p.xs} ${p.sm}` });
export const script = style({
  minHeight: "7em",
  resize: "vertical",
  selectors: { "textarea&": { fontFamily: v.font.family.mono } },
});
export const danger = style({
  selectors: { "button&:enabled": { color: v.color.danger } },
});

export const action = style({
  display:"grid",gridTemplateColumns:"minmax(0,1fr)",gap:p.sm,padding:p.sm,
  borderLeft:"2px solid "+v.color.mint, background:v.color.bg,
});

export const check = style({
  selectors: { [`${section} &`]: { display: "flex", alignItems: "center", gap: p.sm, color: "inherit", whiteSpace: "nowrap" } },
});

// Model rows: label on the left, an always-editable underlined note on the right.
export const model = style({
  display: "grid", gridTemplateColumns: "minmax(0,auto) minmax(0,1fr)", alignItems: "center",
  gap: p.sm, fontSize: v.font.size.sm,
  selectors: { "&[data-checked=false]": { color: v.color.textMuted } },
});
export const note = style({
  selectors: {
    [`${section} input&`]: {
      background: "transparent", border: "none", borderBottom: `1px solid rgb(from ${v.color.border} r g b / 0.6)`,
      borderRadius: 0, padding: `2px 0`, color: v.color.text, width: "100%",
    },
    [`${section} ${model}[data-checked=false] input&`]: { color: v.color.textMuted },
    [`${section} input&:focus`]: { borderBottomColor: v.color.accent, outline: "none" },
    [`${section} input&::placeholder`]: { color: v.color.textMuted, opacity: 0.7 },
  },
});

// Reads as plain text until clicked; the focused field shows an underline.
export const title = style({
  selectors: {
    [`${bar} input&`]: {
      background: "transparent", border: "none", borderBottom: "1px solid transparent", borderRadius: 0,
      padding: `2px 0`, fontWeight: 600, cursor: "text",
    },
    [`${bar} input&:hover`]: { borderBottomColor: `rgb(from ${v.color.border} r g b / 0.6)` },
    [`${bar} input&:focus`]: { borderBottomColor: v.color.accent, outline: "none" },
  },
});
export const format = style({
  selectors: {
    [`${bar} select&`]: {
      borderRadius: 20, padding: `2px 8px`, color: v.color.mint, fontSize: v.font.size.sm, fieldSizing: "content",
    },
  },
});
