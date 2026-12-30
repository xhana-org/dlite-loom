export { barAction, titleText, tool } from "./Document.css";
import { globalStyle, style } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, space, stroke } = vars;

export const list = style({ display: "grid", gap: space[2], margin: 0, padding: 0, listStyle: "none" });
/** One checked model: its key, the uncheck button, and an optional usage note below. */
export const entry = style({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) auto",
  alignItems: "center",
  gap: `${space[1]} ${space[2]}`,
});
export const key = style({
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  selectors: { [`${entry}[data-offered=false] &`]: { color: neutral.muted, textDecoration: "line-through" } },
});
export const note = style({});
globalStyle(`${entry} > input.${note}`, {
  gridColumn: "1 / -1",
  width: "100%",
  padding: `${space[1]} ${space[2]}`,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.sm,
  background: color.bg,
  color: color.text,
  fontSize: font.size.xs,
  outline: "none",
});
globalStyle(`${entry} > input.${note}:focus`, { borderColor: color.accent });
globalStyle(`${entry} > input.${note}::placeholder`, { color: neutral.muted });
export const empty = style({ color: neutral.muted, fontSize: font.size.xs, margin: 0 });
