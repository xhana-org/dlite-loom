export { hint, summaryBox, titleText } from "./Document.css";
import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, space } = vars;

export const guide = style({ margin: `${space[2]} 0 0`, whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontFamily: "inherit" });
export const problem = style({ color: color.danger, margin: 0 });
globalStyle(`${problem}, ${guide}`, { fontSize: font.size.sm });
