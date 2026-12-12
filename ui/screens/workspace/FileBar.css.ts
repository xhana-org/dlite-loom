import { style } from "@vanilla-extract/css";
import { vars as v } from "../../shared/tokens/theme.css";
export const prompt = style({
  background: v.color.surface,
  color: v.color.text,
  border: `1px solid ${v.color.border}`,
  padding: v.space.md,
});
export const toolbar = style({
  paddingBlock: v.space.xs,
  fontSize: v.font.size.sm,
});
export const exportButton = style({
  selectors: {
    "button&:enabled": { color: v.color.mint, borderColor: v.color.mint },
  },
});
export const changed = style({ color: v.color.gold });
export const error = style({ color: v.color.danger });
