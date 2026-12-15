export { bar, grow, muted } from "./workspaceParts.css";
import { style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, space, stroke } = vars;
export const prompt = style({
  background: color.surface,
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  padding: space[3],
});
export const toolbar = style({
  paddingBlock: space[1],
  fontSize: font.size.xs,
});
export const exportButton = style({
  selectors: {
    "button&:enabled": { color: color.mint, borderColor: color.mint },
  },
});
export const changed = style({ color: color.gold });
export const error = style({ color: color.danger });
