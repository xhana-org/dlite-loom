import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, shadow, size, space, stroke, zIndex } = vars;
const rowHeight = size[7];

/** Bottom up: the first command is the lowest row, next to the input field. */
export const list = style({
  position: "absolute",
  bottom: `calc(100% + ${space[1]})`,
  left: space[2],
  right: space[2],
  zIndex: zIndex.popover,
  display: "flex",
  flexDirection: "column-reverse",
  // Eight rows, fewer over a phone's keyboard.
  maxHeight: `min(calc(${rowHeight} * 8 + 2 * (${space[1]} + ${stroke[1]})), 60dvh)`,
  margin: 0,
  padding: space[1],
  listStyle: "none",
  overflowX: "hidden",
  overflowY: "auto",
  overscrollBehavior: "contain",
  scrollbarWidth: "none",
  touchAction: "pan-y",
  background: color.surface,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.xl,
  boxShadow: shadow.float,
  userSelect: "none",
});

export const row = style({
  flexShrink: 0,
  overflow: "clip",
  borderRadius: radius.md,
  selectors: { "&[data-picked]": { background: color.selected } },
});

export const track = style({ display: "flex", height: rowHeight });

export const command = style({});
globalStyle(`button.${command}${command}`, {
  flexShrink: 0,
  width: "100%",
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
  transition: `width ${motion.duration.base} ${motion.ease.out}`,
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});
globalStyle(`${track}[data-open] > button.${command}${command}`, { width: "calc(100% - var(--actions-width, 0px))" });
globalStyle(`${track}[data-swiping] > button.${command}${command}`, { width: "calc(100% - var(--row-offset, 0px))", transition: "none" });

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
  width: size[9],
  height: size[6.5],
  padding: 0,
  border: "none",
  borderRadius: radius.md,
  background: tint(color.text, 10),
  color: color.text,
  cursor: "pointer",
});
globalStyle(`button.${action}${action}[data-danger]`, { background: tint(color.danger, 15), color: color.danger });
globalStyle(`button.${action}${action}[aria-label] > svg.lucide`, { width: icon.md, height: icon.md });

export const edit = style({ display: "flex", height: rowHeight, margin: 0 });
export const field = style({});
globalStyle(`input.${field}${field}`, {
  flex: 1,
  minWidth: 0,
  height: "100%",
  padding: `0 ${space[2]}`,
  border: "none",
  borderRadius: radius.lg,
  outline: "none",
  boxShadow: `inset 0 0 0 ${stroke[1]} ${color.accent}`,
  background: color.bg,
  color: color.text,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
});
