export { bar, grow, muted } from "./workspaceParts.css";
import { style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";

const { color, space, font } = vars;
export const prompt = style({
  background: color.surface,
  color: color.text,
  border: `1px solid ${color.border}`,
  padding: space.md,
});
export const toolbar = style({
  paddingBlock: space.xs,
  fontSize: font.size.sm,
});
export const exportButton = style({
  selectors: {
    "button&:enabled": { color: color.mint, borderColor: color.mint },
  },
});
export const changed = style({ color: color.gold });
export const error = style({ color: color.danger });
