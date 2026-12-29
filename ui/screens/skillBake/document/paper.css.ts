import { style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, space } = vars;
export const paper = style({
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  padding: `${space[4]} ${space[4]} ${space[14]}`,
  lineHeight: 1.9,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  caretColor: color.text,
  userSelect: "text",
});
