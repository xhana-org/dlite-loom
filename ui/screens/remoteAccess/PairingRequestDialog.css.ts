import { globalStyle, style } from "@vanilla-extract/css";
import { mix, tint } from "../../shared/tokens/color";
import { dialogScrim } from "../../shared/tokens/dialog";
import { vars } from "../../shared/tokens/theme.css";

const { color, container, font, icon, motion, radius, shadow, size, space, stroke } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const divide = `${stroke[1]} solid ${color.border}`;

export const dialog = style({
  width: container.md,
  maxHeight: "85vh",
  padding: 0,
  display: "flex",
  flexDirection: "column",
  background: color.bg,
  color: color.text,
  border: divide,
  borderRadius: radius.md,
  boxShadow: shadow.float,
  overflow: "hidden",
  selectors: {
    "&:not([open])": { display: "none" },
    "&::backdrop": dialogScrim,
  },
});

export const header = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minHeight: size[12],
  padding: `${space[2]} ${space[4]} ${space[2]} ${space[5]}`,
  borderBottom: divide,
});
globalStyle(`${header} > strong`, {
  flex: 1,
  minWidth: 0,
  fontSize: font.size.base,
  fontWeight: font.weight.semibold,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const titleIcon = style({
  display: "grid",
  placeItems: "center",
  flex: "0 0 auto",
  marginRight: space[0.5],
  color: color.text,
});
globalStyle(`${titleIcon} > svg`, { width: icon.lg, height: icon.lg });

export const aside = style({
  flex: "0 0 auto",
  color: color.textMuted,
  fontSize: font.size.xs,
  whiteSpace: "nowrap",
});

export const body = style({
  display: "flex",
  flexDirection: "column",
  gap: space[3],
  padding: `${space[4]} ${space[5]}`,
  overflowY: "auto",
});

export const card = style({
  display: "flex",
  flexDirection: "column",
  padding: `${space[0.5]} ${space[4]}`,
  borderRadius: radius.xs,
  background: color.surface,
});
globalStyle(`${card} > * + *`, {
  borderTop: `${stroke[1]} solid ${tint(color.border, 55)}`,
});

export const row = style({
  display: "flex",
  alignItems: "center",
  gap: space[4],
  minHeight: size[12],
  paddingBlock: space[3],
});

export const text = style({
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[1],
});
globalStyle(`${text} > b`, {
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  color: color.text,
  overflowWrap: "anywhere",
});
globalStyle(`${text} > span`, {
  color: color.textMuted,
  fontSize: font.size.xs,
  lineHeight: 1.5,
});

export const failure = style({
  margin: 0,
  color: color.danger,
  fontSize: font.size.xs,
});

export const footer = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: space[2],
  padding: `${space[3]} ${space[5]}`,
  borderTop: divide,
});
globalStyle(`${footer} > button`, {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  height: size[8],
  padding: `0 ${space[3.5]}`,
  border: divide,
  borderRadius: radius.md,
  background: color.raised,
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  transition: `background ${ease}, border-color ${ease}, color ${ease}`,
});
globalStyle(`${footer} > button:hover:enabled`, {
  background: color.hover,
  borderColor: color.textMuted,
});
globalStyle(`${footer} > button[data-primary]`, {
  background: color.accent,
  borderColor: color.accent,
  color: color.onAccent,
  fontWeight: font.weight.semibold,
});
globalStyle(`${footer} > button[data-primary]:hover:enabled`, {
  background: mix(color.text, 14, color.accent),
  borderColor: mix(color.text, 14, color.accent),
  color: color.onAccent,
});
globalStyle(`${footer} > button:disabled`, {
  opacity: 0.5,
  cursor: "default",
});
