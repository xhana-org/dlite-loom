export { grow, muted } from "../workspaceParts.css";
export { property, propertyName, titleLine } from "./PropertyField.css";
import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { font, space, stroke, color } = vars;
export { section, row } from "./sections.css";

/** One end of a connection: its heading, then that node's fields. */
export const direction = style({
  display: "flex",
  flexDirection: "column",
  paddingTop: space[2],
});

export const directionHead = style({
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  color: color.accent,
  paddingBottom: space[1],
});

globalStyle(`${direction} > * + *`, {
  borderTop: `${stroke[1]} solid ${tint(color.border, 40)}`,
});
globalStyle(`${direction} > ${directionHead} + *`, {
  borderTop: "none",
});

export const note = style({
  paddingBlock: space[2.5],
  fontSize: font.size.xs,
  color: color.textMuted,
});
