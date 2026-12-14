import { style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";

const { color, space, control, font } = vars;
const line = `${control.stroke} solid ${control.line}`;
export const tooltip = style({
  position: "fixed",
  inset: "auto",
  margin: 0,
  pointerEvents: "none",
  maxWidth: `min(90vw, ${control.tipWidth})`,
  background: color.bg,
  color: color.text,
  border: line,
  boxShadow: control.shadow,
  borderRadius: control.radius,
  padding: `${space.tight} ${space.inset}`,
  fontSize: font.size.sm,
  overflowWrap: "anywhere",
});
