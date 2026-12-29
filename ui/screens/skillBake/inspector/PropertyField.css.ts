import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { responsive } from "../../../shared/tokens/responsive";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, size, space, stroke } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const property = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: space[3],
  minHeight: size[10],
  paddingBlock: space[2.5],
  minWidth: 0,
});

export const propertyName = style({
  flex: "1 1 0%",
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
});

export const titleLine = style({
  display: "flex",
  alignItems: "baseline",
  flexWrap: "wrap",
  columnGap: space[2],
  rowGap: space[0.5],
});

globalStyle(`${titleLine} > b`, {
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  color: color.text,
  lineHeight: 1.35,
  transition: `color ${ease}`,
});
globalStyle(`${property}:has(button[role=switch][aria-checked=false]) ${titleLine} > b`, {
  color: tint(color.text, 62),
});
globalStyle(`${propertyName} small`, {
  color: color.textMuted,
  fontWeight: font.weight.normal,
  fontSize: font.size.xs,
  lineHeight: 1.4,
  overflowWrap: "anywhere",
});

export const inlineStatus = style({});
globalStyle(`button.${inlineStatus}${inlineStatus}`, {
  display: "inline-flex",
  alignItems: "center",
  padding: 0,
  margin: 0,
  minHeight: 0,
  border: "none",
  borderRadius: radius.xs,
  background: "transparent",
  color: tint(color.text, 48),
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  lineHeight: 1.2,
  cursor: "pointer",
  userSelect: "none",
  outline: "none",
  transition: `color ${ease}`,
});
globalStyle(`${property}:has(button[role=switch][aria-checked=false]) button.${inlineStatus}${inlineStatus}`, {
  color: tint(color.text, 34),
});
globalStyle(`button.${inlineStatus}${inlineStatus}:hover:enabled`, {
  color: tint(color.text, 80),
});
globalStyle(`button.${inlineStatus}${inlineStatus}:active:enabled`, {
  color: color.text,
});

export const propertyValue = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-end",
  flex: "0 1 auto",
  minWidth: 0,
  maxWidth: "56%",
  gap: space[1.5],
});

globalStyle(`${propertyValue} select[data-dropdown]`, {
  maxWidth: "100%",
  minWidth: 0,
  minHeight: size[8],
  padding: `${space[1]} ${space[1.5]}`,
  border: "none",
  borderRadius: radius.sm,
  background: "transparent",
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  textAlign: "right",
  outline: "none",
  transition: `background-color ${ease}, color ${ease}`,
});
globalStyle(`${propertyValue} select[data-dropdown]:enabled:hover`, {
  "@media": { [responsive.finePointer]: { backgroundColor: tint(color.text, 5) } },
});
globalStyle(`${propertyValue} select[data-dropdown]:focus-visible`, {
  backgroundColor: tint(color.text, 5),
  outline: "none",
});
globalStyle(`${propertyValue} select[data-dropdown]:disabled`, {
  color: color.textMuted,
  cursor: "default",
});

export const selectTrigger = style({});
globalStyle(`button.${selectTrigger}${selectTrigger}`, {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: space[1.5],
  maxWidth: "100%",
  minWidth: 0,
  height: size[9],
  minHeight: size[9],
  padding: `0 ${space[1.5]}`,
  margin: 0,
  border: "none",
  borderRadius: radius.sm,
  background: "transparent",
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  cursor: "pointer",
  outline: "none",
  transition: `background ${ease}`,
});
globalStyle(`button.${selectTrigger}${selectTrigger}:enabled:hover`, {
  background: tint(color.text, 5),
});
globalStyle(`button.${selectTrigger}${selectTrigger}:disabled`, {
  color: color.textMuted,
  cursor: "default",
});
globalStyle(`button.${selectTrigger}${selectTrigger} > span`, {
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});
globalStyle(`button.${selectTrigger}${selectTrigger} > svg`, {
  width: icon.md,
  height: icon.md,
  flexShrink: 0,
  color: color.textMuted,
});

globalStyle(`${propertyValue} input`, {
  width: "100%",
  minWidth: "9em",
  minHeight: size[8],
  padding: `${space[1]} ${space[2.5]}`,
  background: tint(color.text, 5),
  border: `${stroke[1]} solid transparent`,
  borderRadius: radius.xs,
  color: color.text,
  fontSize: font.size.xs,
  lineHeight: 1.4,
  textAlign: "right",
  outline: "none",
  transition: `border-color ${ease}, background-color ${ease}`,
  "@media": { [responsive.touch]: { minHeight: size[9], fontSize: `max(16px, ${font.size.xs})` } },
});
globalStyle(`${propertyValue} input:hover`, { background: tint(color.text, 7) });
globalStyle(`${propertyValue} input:focus`, { background: color.bg, borderColor: color.accent });
globalStyle(`${propertyValue} input::placeholder`, { color: neutral.muted });
