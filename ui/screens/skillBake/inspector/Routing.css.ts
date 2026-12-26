export { grow, muted } from "../workspaceParts.css";
import { style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { radius, space, stroke, color } = vars;
export { section, row } from "./sections.css";
export const edgeFields = style({
  display: "grid",
  gap: space[3],
  padding: space[3],
  borderRadius: radius.xl,
  background: color.bg,
  border: `${stroke[1]} solid ${color.border}`,
});
/** One end of a connection: its heading, then that node's fields. */
export const direction = style({
  display: "grid",
  gap: space[2],
  paddingBottom: space[2.5],
  borderBottom: `${stroke[1]} solid ${color.border}`,
});
