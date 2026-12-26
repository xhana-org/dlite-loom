import { style } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { font, radius, space, stroke, color } = vars;
export { property, propertyName, propertyValue } from "./PropertyField.css";
export { row } from "./sections.css";
export const directory = style({
  color: neutral.muted,
  background: color.bg,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.lg,
  padding: `${space[1.5]} ${space[2.5]}`,
  overflowWrap: "anywhere",
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  lineHeight: 1.45,
  userSelect: "text",
});
