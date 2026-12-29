import { style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

export { section } from "./sections.css";
export const hint = style({
  paddingBlock: `${vars.space[2.5]} ${vars.space[1]}`,
  fontSize: vars.font.size.xs,
  fontWeight: vars.font.weight.bold,
  color: vars.color.text,
  letterSpacing: "0.01em",
});
