import { style, globalStyle } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, font, motion, radius, space, size, stroke } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const section = style({
  display: "grid",
  gridTemplateColumns: "minmax(0,1fr)",
  gap: space[2.5],
  padding: `${space[3]} ${space[3.5]}`,
  borderBottom: `${stroke[1]} solid ${color.border}`,
  selectors: { "&:last-child": { borderBottom: "none" } },
});
export const row = style({ display: "flex", flexWrap: "wrap", minWidth: 0, alignItems: "center", gap: space[1.5] });

globalStyle(`${section} > strong`, {
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  color: neutral.muted,
});
globalStyle(`${section} label`, {
  display: "grid",
  gap: space[1],
  color: neutral.muted,
  fontSize: font.size.xs,
});
globalStyle(`${section} button`, {
  flex: "0 0 auto",
  maxWidth: "100%",
  whiteSpace: "normal",
  wordBreak: "keep-all",
  overflowWrap: "anywhere",
  lineHeight: 1.4,
  minHeight: size[8],
});
globalStyle(`${section} ${row} button`, {
  padding: `${space[1]} ${space[2.5]}`,
  borderRadius: radius.lg,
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
