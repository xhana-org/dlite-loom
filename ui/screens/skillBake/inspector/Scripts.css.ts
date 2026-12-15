export { grow, muted } from "../workspaceParts.css";
import { style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, space, stroke } = vars;
export { section, row, item } from "./sections.css";
export const script = style({
  minHeight: "7em",
  resize: "vertical",
  selectors: { "textarea&": { fontFamily: font.family.mono } },
});
export const action = style({
  display:"grid",gridTemplateColumns:"minmax(0,1fr)",gap:space[2],padding:space[2],
  borderLeft:stroke[2] + " solid "+color.border, background:color.bg,
});
