import { style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color } = vars;
export const paper = style({
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  padding: "18px 24px 50px",
  lineHeight: 1.9,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  caretColor: color.text,
  userSelect: "text",
});
