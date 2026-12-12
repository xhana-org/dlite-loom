import { style } from "@vanilla-extract/css";
import { vars as v } from "../../../shared/tokens/theme.css";

const c = v.color,
  p = v.space;
export const dialog = style({
  width: "min(640px,85vw)",
  maxHeight: "90vh",
  overflowY: "auto",
  background: c.surface,
  color: c.text,
  padding: p.lg,
  border: `1px solid ${c.border}`,
  borderRadius: v.radius.md,
  selectors: {
    "&::backdrop": { background: `rgb(from ${c.bg} r g b / 0.76)` },
  },
});
export const header = style({
  display: "flex",
  gap: p.md,
  alignItems: "center",
});
export const list = style({
  maxHeight: "45vh",
  overflow: "auto",
  scrollbarGutter: "stable",
  background: c.bg,
  borderRadius: v.radius.md,
  marginBottom: p.md,
});
export const row = style({
  padding: p.md,
  borderBottom: `1px solid ${c.border}`,
});
export const location = style({
  fontFamily: v.font.family.mono,
  overflowWrap: "anywhere",
  userSelect: "text",
});
export const label = style({ maxWidth: "35%", overflowWrap: "anywhere" });
export const path = style([location, { flex: 1, minWidth: 0 }]);
export const issue = style({
  color: c.danger,
  fontSize: v.font.size.sm,
  marginTop: p.xs,
  overflowWrap: "anywhere",
});
export const success = style({ color: c.mint });
export const write = style({
  selectors: { "button&:enabled": { color: c.mint, borderColor: c.mint } },
});
