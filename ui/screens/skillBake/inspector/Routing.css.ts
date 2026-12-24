export { grow, muted } from "../workspaceParts.css";
import { style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { radius, space, color } = vars;
export { section, row, item } from "./sections.css";
export const edgeFields = style({
  display:"grid",gap:space[2],padding:space[2],borderRadius:radius.lg,background:color.surface,
});
/** One end of a connection: its heading, then that node's fields. */
export const direction = style({ display:"grid", gap:space[1] });
