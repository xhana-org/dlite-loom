import { style, globalStyle } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, font, motion, radius, space, size, stroke } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const section = style({
  display: "flex",
  flexDirection: "column",
  gap: 0,
  margin: `${space[2.5]} ${space[3]}`,
  padding: `${space[0.5]} ${space[3.5]}`,
  borderRadius: radius.xs,
  background: color.surfaceLight,
});
export const row = style({ display: "flex", flexWrap: "wrap", minWidth: 0, alignItems: "center", gap: space[1.5] });

globalStyle(`${section} > * + *`, {
  borderTop: `${stroke[1]} solid ${tint(color.border, 55)}`,
});
globalStyle(`${section} > strong`, {
  paddingBlock: `${space[2.5]} ${space[1.5]}`,
  fontSize: font.size.xs,
  fontWeight: font.weight.bold,
  color: color.text,
  letterSpacing: "0.01em",
});
globalStyle(`${section} > strong + *`, {
  borderTop: "none",
});
globalStyle(`${section} label`, {
  color: neutral.muted,
  fontSize: font.size.xs,
});
globalStyle(`${section} ${row} button`, {
  flex: "0 0 auto",
  maxWidth: "100%",
  whiteSpace: "normal",
  wordBreak: "keep-all",
  overflowWrap: "anywhere",
  lineHeight: 1.4,
  minHeight: size[7],
  padding: `${space[1]} ${space[2.5]}`,
  borderRadius: radius.sm,
  background: color.raised,
  border: `${stroke[1]} solid ${color.border}`,
  color: color.text,
  fontSize: font.size.xs,
  transition: `background-color ${ease}, border-color ${ease}`,
});
globalStyle(`${section} ${row} button:enabled:hover`, {
  background: color.hover,
  borderColor: color.textMuted,
});
globalStyle(`${section} ${row} button[aria-label]`, { minWidth: size[8], paddingInline: space[1.5] });
globalStyle(`${row} > :is(input,select,textarea)`, { maxWidth: "100%" });
