export { paper, stack, pageInfo, hint } from "./Document.css";
import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, space } = vars;

export const title = style({ fontSize: font.size.base, fontWeight: font.weight.medium });
export const guide = style({ margin: `${space[4]} 0 0`, whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontFamily: "inherit" });
export const problem = style({ color: color.danger });
globalStyle(`${problem}, ${guide}`, { fontSize: font.size.sm });
