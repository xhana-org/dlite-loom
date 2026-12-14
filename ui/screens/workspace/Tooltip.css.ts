import { style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, stroke, shadow, radius, space, container } = vars;
const line = `${stroke[1]} solid ${color.line}`;
export const tooltip = style({
  position: "fixed",
  inset: "auto",
  margin: 0,
  pointerEvents: "none",
  maxWidth: container.sm,
  background: color.bg,
  color: color.text,
  border: line,
  boxShadow: shadow.float,
  borderRadius: radius.xl,
  padding: `${space[1.5]} ${space[2.5]}`,
  fontSize: font.size.xs,
  overflowWrap: "anywhere",
});
