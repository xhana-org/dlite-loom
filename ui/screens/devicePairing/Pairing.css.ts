import { style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";

const { font, space, stroke, color } = vars;
export { page, card, form, primary, danger } from "./connectionForm.css";
export const code = style({
  letterSpacing: "0.4em",
  textAlign: "center",
  fontVariantNumeric: "tabular-nums",
  fontSize: `calc(${font.size.base} * 1.5)`,
});
export const section = style({
  display: "flex",
  flexDirection: "column",
  gap: space[2],
  paddingTop: space[3],
  borderTop: `${stroke[1]} solid ${color.border}`,
});
