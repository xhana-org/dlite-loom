import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, container, font, radius, size, space } = vars;

export const view = style({
  flex: 1,
  minHeight: 0,
  overflow: "auto",
  overscrollBehavior: "contain",
  background: color.bg,
  color: color.text,
  userSelect: "text",
  fontSize: font.size.sm,
  lineHeight: 1.75,
  outline: "none",
});

/** The bottom leaves room to scroll the last line clear of the button over it. */
export const page = style({
  maxWidth: container["4xl"],
  marginInline: "auto",
  padding: `${space[4]} ${space[4]} calc(${size[12]} + ${space[4]})`,
});
// A document's headings stand apart by size, where a reply's stay near its text.
globalStyle(`${view} ${page} h1`, { fontSize: `calc(${font.size.base} * 1.5)` });
globalStyle(`${view} ${page} h2`, { fontSize: `calc(${font.size.base} * 1.25)` });
globalStyle(`${page} img`, { maxWidth: "100%", height: "auto", borderRadius: radius.md });
