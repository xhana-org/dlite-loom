export { paper, stack, pageInfo, titleRow, titleInput, hint, descriptionInput, tool } from "./Document.css";
import { style } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { font, space } = vars;

export const list = style({ display: "grid", gap: space[1], margin: 0, padding: 0, listStyle: "none" });
/** One checked model: its key, its note, and the uncheck button. */
export const entry = style({
  display: "grid",
  gridTemplateColumns: "minmax(10ch, auto) minmax(0, 1fr) auto",
  alignItems: "center",
  gap: space[2],
});
export const key = style({
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  selectors: { [`${entry}[data-offered=false] &`]: { color: neutral.muted, textDecoration: "line-through" } },
});
export const empty = style({ color: neutral.muted, fontSize: font.size.xs, margin: 0 });
