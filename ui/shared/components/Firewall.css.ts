import { style } from "@vanilla-extract/css";
import { vars } from "../tokens/theme.css";
export const panel = style({
  color: vars.color.danger,
  padding: vars.space[3],
  overflow: "auto",
});
