import { globalStyle, style } from "@vanilla-extract/css";
import { responsive } from "../../../shared/tokens/responsive";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, font, motion, radius, size, space, stroke } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const property = style({
  display: "grid",
  flex: 1,
  minWidth: 0,
  alignItems: "center",
  gap: space[2.5],
  gridTemplateColumns: "minmax(0, 2fr) minmax(0, 3fr)",
});
export const propertyName = style({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: `0 ${space[1]}`,
  minWidth: 0,
  color: neutral.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  lineHeight: 1.35,
  overflowWrap: "anywhere",
});
globalStyle(`${propertyName} small`, {
  flexBasis: "100%",
  color: neutral.muted,
  fontWeight: font.weight.normal,
  fontSize: "0.9em",
  overflowWrap: "anywhere",
});
export const propertyValue = style({ display: "grid", minWidth: 0, gap: space[1.5] });

const control = {
  width: "100%",
  minWidth: 0,
  minHeight: size[8],
  padding: `${space[1]} ${space[2.5]}`,
  background: color.bg,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.lg,
  color: color.text,
  fontSize: font.size.xs,
  lineHeight: 1.4,
  boxShadow: "inset 0 1px 2px rgb(0 0 0 / .16)",
  transition: `border-color ${ease}, background-color ${ease}`,
};

globalStyle(`${propertyValue} select[data-dropdown]`, {
  ...control,
  fontWeight: font.weight.medium,
  "@media": { [responsive.touch]: { minHeight: size[10], fontSize: `max(16px, ${font.size.xs})` } },
});
globalStyle(`${propertyValue} select[data-dropdown]:enabled:hover`, {
  "@media": { [responsive.finePointer]: { backgroundColor: color.raised, borderColor: color.textMuted } },
});
globalStyle(`${propertyValue} select[data-dropdown]:focus-visible`, {
  borderColor: color.accent,
  outline: "none",
});
globalStyle(`${propertyValue} input`, {
  ...control,
  outline: "none",
  "@media": { [responsive.touch]: { minHeight: size[10], fontSize: `max(16px, ${font.size.xs})` } },
});
globalStyle(`${propertyValue} input:hover`, { borderColor: color.textMuted });
globalStyle(`${propertyValue} input:focus`, { borderColor: color.accent });
globalStyle(`${propertyValue} input::placeholder`, { color: neutral.muted });
