import { style, globalStyle } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, space, size, stroke } = vars;
export const section = style({
  display: "grid",
  gridTemplateColumns: "minmax(0,1fr)",
  gap: space[3],
  padding: space[3],
  borderBottom: `${stroke[1]} solid ${color.border}`,
});
export const row = style({ display: "flex", flexWrap:"wrap", minWidth:0, alignItems: "center", gap: space[1.5] });
export const item = style({
  display: "grid",
  gap: space[1],
  gridTemplateColumns: "minmax(0,1fr)",
  fontSize: font.size.xs,background:color.surface,padding:space[2],borderRadius:radius.lg,
});
globalStyle(`${section} label`, {
  display: "grid",
  gap: space[1],
  color: neutral.muted,
  fontSize: font.size.xs,
});
globalStyle(`${section} button`, {
  flex:"0 0 auto", maxWidth:"100%", whiteSpace:"normal", wordBreak:"keep-all",
  overflowWrap:"anywhere", lineHeight:1.45, minHeight:size[8],
});
globalStyle(`${section} ${row} button`, {padding:`${space[1]} ${space[3]}`, borderRadius:radius.xl});
globalStyle(`${section} ${row} button[aria-label]`, {minWidth:size[8],paddingInline:space[1.5]});
globalStyle(`${row} > :is(input,select,textarea)`, {maxWidth:"100%"});
