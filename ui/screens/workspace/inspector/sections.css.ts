import { style, globalStyle } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, space, control, font, radius } = vars;
export const section = style({
  display: "grid",
  gridTemplateColumns: "minmax(0,1fr)",
  gap: space.md,
  padding: space.md,
  borderBottom: `1px solid ${color.border}`,
});
export const row = style({ display: "flex", flexWrap:"wrap", minWidth:0, alignItems: "center", gap: space.tight });
export const item = style({
  display: "grid",
  gap: space.xs,
  gridTemplateColumns: "minmax(0,1fr)",
  fontSize: font.size.sm,background:neutral.raised,padding:space.sm,borderRadius:radius.md,
});
globalStyle(`${section} label`, {
  display: "grid",
  gap: space.xs,
  color: neutral.muted,
  fontSize: font.size.sm,
});
globalStyle(`${section} button`, {
  flex:"0 0 auto", maxWidth:"100%", whiteSpace:"normal", wordBreak:"keep-all",
  overflowWrap:"anywhere", lineHeight:1.45, minHeight:control.target,
});
globalStyle(`${section} ${row} button`, {padding:`${space.xs} ${space.md}`, borderRadius:control.radius});
globalStyle(`${section} ${row} button[aria-label]`, {minWidth:control.target,paddingInline:space.tight});
globalStyle(`${row} > :is(input,select,textarea)`, {maxWidth:"100%"});
