import { style } from "@vanilla-extract/css";
import { vars } from "../tokens/theme.css";

export const icon = style({
  width: vars.icon.lg,
  height: vars.icon.lg,
  flexShrink: 0,
  display: "block",
});
