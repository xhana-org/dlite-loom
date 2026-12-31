import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, radius, shadow, size, space, stroke, zIndex } = vars;
const rowHeight = size[6.5];
const compactRowHeight = size[10];
/** Aligns with CommandBar's input column: bar padding + side button + form gap. */
const fieldInset = `calc(${size[10]} + 2 * ${space[2]})`;

/** Bottom up: the first command is the lowest row, next to the input field. */
export const list = style({
  position: "absolute",
  bottom: `calc(100% + ${space[1]})`,
  left: fieldInset,
  right: fieldInset,
  zIndex: zIndex.popover,
  display: "flex",
  flexDirection: "column-reverse",
  // Eight rows, fewer over a phone's keyboard.
  maxHeight: `min(calc(${rowHeight} * 8 + 2 * ${space[1]}), 60dvh)`,
  margin: 0,
  padding: space[1],
  listStyle: "none",
  overflowX: "hidden",
  overflowY: "auto",
  overscrollBehavior: "contain",
  scrollbarWidth: "none",
  touchAction: "pan-y",
  background: tint(color.surface, 60),
  borderRadius: radius.md,
  boxShadow: shadow.float,
  userSelect: "none",
  selectors: {
    "&[data-placement=down]": {
      bottom: "auto",
      top: `calc(100% + ${space[1.5]})`,
      left: 0,
      right: 0,
      flexDirection: "column",
    },
    "&[data-capsule]": {
      left: 0,
      right: 0,
    },
  },
  "@media": {
    [responsive.compact]: {
      left: space[2],
      right: space[2],
      maxHeight: `min(calc(${compactRowHeight} * 8 + 2 * ${space[1]}), 60dvh)`,
      selectors: {
        "&[data-capsule]": {
          left: 0,
          right: 0,
        },
      },
    },
  },
});

export const row = style({
  flexShrink: 0,
  overflow: "clip",
  borderRadius: radius.sm,
  selectors: { "&[data-picked]": { background: color.selected } },
});

export const track = style({
  display: "flex",
  height: rowHeight,
  "@media": { [responsive.compact]: { height: compactRowHeight } },
});

export const command = style({});
globalStyle(`button.${command}${command}`, {
  flex: 1,
  minWidth: 0,
  height: "100%",
  padding: `0 ${space[2]}`,
  border: "none",
  borderRadius: 0,
  background: "transparent",
  color: color.text,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  textAlign: "start",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  cursor: "pointer",
});

export const actions = style({
  display: "flex",
  flexShrink: 0,
  alignItems: "center",
  gap: space[1],
  paddingInline: space[1],
});

export const action = style({});
globalStyle(`button.${action}${action}`, {
  display: "grid",
  placeItems: "center",
  width: size[6.5],
  height: size[5.5],
  padding: 0,
  border: "none",
  borderRadius: radius.sm,
  background: tint(color.text, 10),
  color: color.text,
  cursor: "pointer",
  "@media": {
    [responsive.compact]: {
      width: size[9],
      height: size[8],
      borderRadius: radius.md,
    },
  },
});
globalStyle(`button.${action}${action}[data-danger]`, { background: tint(color.danger, 15), color: color.danger });
globalStyle(`button.${action}${action}[aria-label] > svg.lucide`, {
  width: icon.sm,
  height: icon.sm,
  "@media": { [responsive.compact]: { width: icon.md, height: icon.md } },
});

export const edit = style({
  display: "flex",
  height: rowHeight,
  margin: 0,
  "@media": { [responsive.compact]: { height: compactRowHeight } },
});
export const field = style({});
globalStyle(`input.${field}${field}`, {
  flex: 1,
  minWidth: 0,
  height: "100%",
  padding: `0 ${space[2]}`,
  border: "none",
  borderRadius: radius.sm,
  outline: "none",
  boxShadow: `inset 0 0 0 ${stroke[1]} ${color.accent}`,
  background: color.bg,
  color: color.text,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
});
