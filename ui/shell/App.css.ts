import { style } from "@vanilla-extract/css";
import { vars } from "../shared/tokens/theme.css";

export const root = style({
  height: "100%",
  display: "grid",
  placeItems: "center",
  color: vars.color.textMuted,
});
