import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, font, motion, radius, size, space } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const list = style({
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
  margin: 0,
  padding: `${space[1.5]} 0 ${space[2]}`,
  listStyle: "none",
});
export const item = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minHeight: size[8],
  minWidth: 0,
});
globalStyle(`${item} > input[type=checkbox]`, {
  accentColor: color.accent,
  cursor: "pointer",
  flex: "0 0 auto",
});
export const name = style({
  selectors: {
    [`${item} > button&`]: {
      flex: "1 1 auto",
      minHeight: size[7],
      padding: `${space[1]} ${space[2]}`,
      background: "transparent",
      border: "none",
      borderRadius: radius.xs,
      textAlign: "start",
      color: neutral.text,
      fontSize: font.size.sm,
      transition: `background ${ease}`,
    },
    [`${item} > button&:hover`]: { background: tint(color.text, 5) },
    [`${item} > button&[aria-current=true]`]: {
      background: tint(color.selected, 55),
      color: color.text,
      fontWeight: font.weight.semibold,
    },
  },
});
export const note = style({ flex: "0 0 auto", color: neutral.muted, fontSize: font.size.xs });
