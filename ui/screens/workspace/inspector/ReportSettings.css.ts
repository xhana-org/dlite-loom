import { style } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { space, font, radius } = vars;
export { property, propertyName, propertyValue } from "./PropertyField.css";
export { row } from "./sections.css";
export const directory = style({
  color:neutral.text,background:neutral.surface,borderRadius:radius.sm,padding:space.sm,
  overflowWrap:"anywhere",fontSize:font.size.sm,userSelect:"text",
});
