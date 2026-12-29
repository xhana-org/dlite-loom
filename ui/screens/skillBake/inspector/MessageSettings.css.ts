import { style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { font, radius, space, color } = vars;
export { property, propertyName, propertyValue, titleLine } from "./PropertyField.css";
export { row } from "./sections.css";

export const pathBlock = style({
  display: "flex",
  flexDirection: "column",
  gap: space[2],
  paddingBlock: space[2.5],
  minWidth: 0,
});

export const pathHead = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: space[2.5],
  minWidth: 0,
});

export const directory = style({
  color: color.textMuted,
  background: tint(color.text, 4),
  borderRadius: radius.xs,
  padding: `${space[1.5]} ${space[2.5]}`,
  overflowWrap: "anywhere",
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  lineHeight: 1.45,
  userSelect: "text",
});

export const error = style({
  color: color.danger,
  fontSize: font.size.xs,
});
