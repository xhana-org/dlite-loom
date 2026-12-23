import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, size, space, stroke } = vars;

/** The tab count, as a browser shows it: on the session and in the pane's toolbar. */
export const count = style({});
globalStyle(`button.${count}${count}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[12],
  height: size[12],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.text,
  cursor: "pointer",
});
globalStyle(`button.${count}${count}[data-small]`, { width: size[10], height: size[10] });
globalStyle(`button.${count}${count} > span`, {
  display: "grid",
  placeItems: "center",
  minWidth: size[6.5],
  height: size[6.5],
  paddingInline: space[0.5],
  border: `${stroke[2]} solid currentColor`,
  borderRadius: radius.md,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  lineHeight: 1,
  fontVariantNumeric: "tabular-nums",
});
