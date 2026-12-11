import { style, globalStyle } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";
import { vars as v } from "../../../shared/tokens/theme.css";
const c = v.color;
export const brand = style({
  fontSize: v.font.size.lg,
  letterSpacing: "-0.04em",
});
export const canvas = style({
  flex: 1,
  overflow: "auto",
  scrollbarGutter: "stable",
  backgroundImage: `radial-gradient(${c.border} 1px,transparent 1px)`,
  backgroundSize: "20px 20px",
});
export const svg = style({
  display: "block",
  minWidth: "100%",
  minHeight: "100%",
  touchAction: "none",
  userSelect: "none",
});
export const status = style({ padding: `${v.space.sm} ${v.space.md}` });
export const wire = style({
  cursor: "pointer",
  fill: "none",
  color: c.textMuted,
  selectors: {
    "&[data-active=true], &:hover": { color: c.accent },
  },
});
const base = style({
  cursor: "grab",
  fill: "currentColor",
  ":active": { cursor: "grabbing" },
});
export const card = recipe({
  base,
  variants: {
    kind: {
      Entry: { color: c.mint },
      Role: { color: c.accent },
      Agent: { color: c.violet },
      Shared: { color: c.gold },
    },
  },
});
globalStyle(`${base} rect`, {
  fill: c.surface,
  stroke: c.border,
  strokeWidth: 1.5,
});
globalStyle(`${base}:is(:hover,[data-active=true]) rect`, {
  stroke: "currentColor",
  fill: c.selected,
});
export const kind = style({ fontSize: v.font.size.sm, fontWeight: 600 });
export const name = style({ fill: c.text, fontWeight: 600 });
export const feature = style({ fill: c.textMuted, fontSize: v.font.size.sm });
