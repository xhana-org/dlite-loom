import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { mix, tint } from "../../../shared/tokens/color";
import { glassSurface } from "../../../shared/tokens/glass";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, radius, space, size } = vars;
export const panel = style({
  width: "100%",
  display: "grid",
  gap: space[2.5],
  padding: space[2],
  ...glassSurface({ alpha: 0.56, blur: vars.glass.blur.lg }),
  borderRadius: radius["3xl"],
  color: color.text,
  fontSize: font.size.sm,
});
export const row = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: space[0.5],
  minWidth: 0,
});
export const controls = style({
  isolation: "isolate",
  display: "flex",
  flexWrap: "nowrap",
  alignItems: "center",
  gap: space[2],
  minWidth: 0,
});
export const muted = style({ color: color.textMuted, fontSize: font.size.xs });
export const modelBar = style({
  flex: "1 1 0",
  minWidth: 0,
  display: "flex",
  alignItems: "center",
  gap: space[1],
  minHeight: size[10],
  padding: space[1],
  background: color.bg,
  borderRadius: radius.full,
  overflow: "hidden",
  boxShadow: `inset 0 1px 2px rgb(0 0 0 / .22), inset 0 -1px 0 ${tint(color.text, 3)}`,
});
export const roleChip = style({});
const flow = keyframes({
  from: { transform: "translateX(0)" },
  to: { transform: "translateX(-50%)" },
});
export const model = style({});
globalStyle(`${panel} ${model}`, {
  flex: "1 1 0",
  minWidth: 0,
  minHeight: size[8],
  padding: `0 ${space[2.5]} 0 ${space[1.5]}`,
  background: "transparent",
  color: color.text,
  border: 0,
  borderRadius: radius.full,
  textAlign: "start",
  overflow: "hidden",
  whiteSpace: "nowrap",
  fontWeight: font.weight.normal,
});
globalStyle(`${panel} ${model}:enabled:hover`, { background: tint(color.text, 6), color: color.text });
export const modelViewport = style({
  display: "block",
  width: "100%",
  overflow: "hidden",
});
globalStyle(`${model}[data-flow=yes] ${modelViewport}`, {
  maskImage: "linear-gradient(to right, transparent, black 8px, black calc(100% - 8px), transparent)",
  WebkitMaskImage: "linear-gradient(to right, transparent, black 8px, black calc(100% - 8px), transparent)",
  "@media": {
    [responsive.reducedMotion]: {
      maskImage: "none",
      WebkitMaskImage: "none",
      textOverflow: "ellipsis",
    },
  },
});
export const modelTrack = style({
  display: "inline-flex",
  alignItems: "center",
  width: "max-content",
});
globalStyle(`${model}[data-flow=yes] ${modelTrack}`, {
  gap: space[3],
  paddingInlineEnd: space[3],
  animation: `${flow} 10.8s linear infinite`,
  willChange: "transform",
  "@media": {
    [responsive.reducedMotion]: {
      animation: "none",
      gap: 0,
      paddingInlineEnd: 0,
    },
  },
});
globalStyle(`${model}[data-flow=yes]:hover ${modelTrack}`, {
  animationPlayState: "paused",
});
export const modelCopy = style({
  display: "inline-block",
  flex: "none",
  whiteSpace: "nowrap",
});
globalStyle(`${model}[data-flow=yes] ${modelCopy}[aria-hidden=true]`, {
  "@media": { [responsive.reducedMotion]: { display: "none" } },
});
export const start = style({});
globalStyle(`${panel} ${start}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  flex: "none",
  whiteSpace: "nowrap",
  minHeight: size[10],
  padding: `${space[1.5]} ${space[4]}`,
  background: color.accent,
  color: color.onAccent,
  border: 0,
  borderRadius: radius.full,
  fontWeight: font.weight.semibold,
});
globalStyle(`${panel} ${start}[aria-label="시작"]`, {
  position: "relative",
  width: size[10],
  height: size[10],
  aspectRatio: "1",
  padding: 0,
  justifyContent: "center",
  gap: 0,
  boxShadow: "0 1px 2px rgb(0 0 0 / .2)",
});
globalStyle(`${panel} ${start}[aria-label="시작"]::before`, {
  content: '""',
  position: "absolute",
  inset: "-3px",
  borderRadius: "inherit",
  background: color.bg,
  boxShadow: "inset 0 1px 3px rgb(0 0 0 / .28), inset 0 1px 1px rgb(0 0 0 / .14)",
  zIndex: -1,
  pointerEvents: "none",
});
globalStyle(`${panel} ${start}[aria-label="시작"] > svg.lucide`, {
  width: icon.md,
  height: icon.md,
  strokeWidth: 2.2,
  color: color.hover,
});
globalStyle(`${panel} ${start}:enabled:hover`, { background: mix(color.white, 10, color.accent), color: color.onAccent });
globalStyle(`${panel} button:disabled`, { opacity: 0.5 });
globalStyle(`${panel} ${controls} ${muted}`, { flex: "none", whiteSpace: "nowrap" });
export const project = style({});
globalStyle(`${panel} ${project}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  minWidth: 0,
  maxWidth: "40%",
  minHeight: size[8],
  padding: `${space[1]} ${space[3]}`,
  background: "transparent",
  color: color.text,
  border: 0,
  borderRadius: radius.full,
  fontWeight: font.weight.medium,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});
globalStyle(`${panel} button${project}:enabled:hover`, { background: color.hover, color: color.text });
globalStyle(`${project} svg`, { flex: "none", color: color.textMuted });
export const branchEmpty = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  minHeight: size[8],
  padding: `${space[1]} ${space[3]}`,
  color: color.textMuted,
  fontSize: font.size.xs,
});
globalStyle(`${branchEmpty} > svg`, { flex: "none", color: color.textMuted });
// The project's folder icon and the empty-branch icon share one size, matching CompactDropdown's icon.
globalStyle(`${panel} ${project} > svg.lucide, ${panel} ${branchEmpty} > svg.lucide`, {
  width: size[4.5],
  height: size[4.5],
});
// The panel's dropdowns read like its buttons: the same type size and, row by row, the same height.
// This also undoes the touch field's taller box and 16px text, which the panel does not want.
const field = `${panel} :is(${row}, ${controls}) :is(select, button)[data-dropdown]`;
globalStyle(field, {
  background: "transparent",
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  minHeight: size[8],
  paddingBlock: space[1],
  paddingInlineEnd: space[3],
  "@media": { [responsive.touch]: { fontSize: font.size.sm, minHeight: size[8] } },
});
globalStyle(`${field}:not([data-has-icon])`, {
  paddingInlineStart: space[3],
});
globalStyle(`${panel} :is(${row}, ${controls}) button[data-dropdown]:enabled:hover`, {
  "@media": {
    "(hover: hover)": { background: tint(color.text, 8), color: color.text },
    "(hover: none)": { background: "transparent", color: color.text },
  },
});
globalStyle(`${panel} ${controls} :is(select, button)${roleChip}[data-dropdown]`, {
  flex: "none",
  minHeight: size[8],
  paddingBlock: 0,
  paddingInlineEnd: space[2.5],
  background: tint(color.text, 7),
  color: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  borderRadius: radius.full,

  "@media": { [responsive.touch]: { fontSize: font.size.xs, minHeight: size[8] } },
});
globalStyle(`${panel} ${controls} :is(select, button)${roleChip}[data-dropdown]:not([data-has-icon])`, {
  paddingInlineStart: space[2.5],
});
globalStyle(`${panel} ${controls} select${roleChip}[data-dropdown][data-has-icon]`, {
  paddingInlineStart: `calc(${space[2.5]} + ${size[3.5]} + ${space[1.5]})`,
});
globalStyle(`${panel} ${controls} select${roleChip}[data-dropdown] + span`, {
  insetInlineStart: space[2.5],
});
globalStyle(
  `${panel} ${controls} select${roleChip}[data-dropdown] + span > svg.lucide, ${panel} ${controls} button${roleChip}[data-dropdown] > span > svg.lucide`,
  {
    width: size[3.5],
    height: size[3.5],
  },
);
globalStyle(`${panel} ${controls} :is(select, button)${roleChip}[data-dropdown]:enabled:hover`, {
  "@media": {
    "(hover: hover)": { background: tint(color.text, 12), color: color.text },
    "(hover: none)": { background: tint(color.text, 7), color: color.text },
  },
});
// A tap that opens the system picker leaves no ring on the field.
globalStyle(`${field}:focus`, { "@media": { [responsive.touch]: { outline: "none" } } });
