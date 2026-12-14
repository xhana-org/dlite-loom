export { grow, muted } from "../workspaceParts.css";
import { style } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { space, radius } = vars;
export { section, row, item } from "./sections.css";
export const edgeFields = style({
  display:"grid",gap:space.sm,padding:space.sm,borderRadius:radius.md,background:neutral.raised,
});
