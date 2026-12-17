export { bar, grow, muted } from "./workspaceParts.css";
import { style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, space } = vars;
export const toolbar = style({
  flexShrink: 0,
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
