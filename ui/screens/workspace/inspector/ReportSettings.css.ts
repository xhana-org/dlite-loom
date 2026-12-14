import { style } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { font, radius, space, color } = vars;
export { property, propertyName, propertyValue } from "./PropertyField.css";
export { row } from "./sections.css";
export const directory = style({
  color:neutral.text,background:color.surface,borderRadius:radius.sm,padding:space[2],
  overflowWrap:"anywhere",fontSize:font.size.xs,userSelect:"text",
});
