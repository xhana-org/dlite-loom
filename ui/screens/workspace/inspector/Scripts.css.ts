export { grow, muted } from "../workspaceParts.css";
import { style } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, space, font } = vars;
export { section, row, item } from "./sections.css";
export const script = style({
  minHeight: "7em",
  resize: "vertical",
  selectors: { "textarea&": { fontFamily: font.family.mono } },
});
export const action = style({
  display:"grid",gridTemplateColumns:"minmax(0,1fr)",gap:space.sm,padding:space.sm,
  borderLeft:"2px solid "+neutral.border, background:color.bg,
});
