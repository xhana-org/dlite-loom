import { style } from "@vanilla-extract/css";
import { neutral, vars } from "../../shared/tokens/theme.css";

const { space, font } = vars;
export { page, card, form, primary, danger } from "./connectionForm.css";
export const code = style({
  letterSpacing: "0.4em",
  textAlign: "center",
  fontVariantNumeric: "tabular-nums",
  fontSize: `calc(${font.size.lg} * 1.5)`,
});
export const section = style({
  display: "flex",
  flexDirection: "column",
  gap: space.sm,
  paddingTop: space.md,
  borderTop: `1px solid ${neutral.border}`,
});
