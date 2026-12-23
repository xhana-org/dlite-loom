import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, size, space } = vars;

/** The box a view is drawn in. What a view does when narrow follows this box, not the window. */
export const body = style({
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  containerType: "inline-size",
});

/** A blank tab, until an address is entered; also a file with no preview. */
export const blank = style({
  flex: 1,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1.5],
  margin: 0,
  padding: space[4],
  color: color.textMuted,
  fontSize: font.size.sm,
  textAlign: "center",
});
globalStyle(`${blank} > strong`, { color: color.text, fontSize: font.size.base, fontWeight: font.weight.semibold });

export const noneIcon = style({ width: size[10], height: size[10], color: color.textMuted, strokeWidth: 1.5 });
