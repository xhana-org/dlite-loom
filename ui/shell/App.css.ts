import { style } from "@vanilla-extract/css";
import { vars } from "../shared/tokens/theme.css";

export const root = style({
  height: "100%",
  background: vars.color.bg,
  color: vars.color.text,
  fontFamily: vars.font.family.ui,
  fontSize: vars.font.size.md,
});
