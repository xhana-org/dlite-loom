import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";
import { footer } from "./Terminal.css";

const { color, font, space, stroke } = vars;
const border = stroke[1] + " solid " + color.border;
export const customChoice = style({
  gridColumn: "1 / -1",
  flexBasis: "100%",
  minWidth: 0,
  display: "flex",
  alignItems: "center",
  gap: space[2],
  flexWrap: "wrap",
  paddingBlock: space[1],
  borderTop: border,
});
globalStyle(`${customChoice} span`, {
  maxWidth: "100%",
  overflowWrap: "anywhere",
});
globalStyle(`${customChoice} [role=alert]`, {
  color: color.danger,
  flexBasis: "100%",
});
globalStyle(`${footer} ${customChoice} input`, {
  flex: "1 1 16em",
  minWidth: 0,
  maxWidth: "100%",
  fontSize: font.size.sm,
});
globalStyle(`${footer} ${customChoice} button[data-quiet]`, {
  background: "transparent",
  color: color.text,
});
