import { responsive } from "../../../shared/tokens/responsive";
import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, space, font } = vars;

export const bar = style({
  display:"flex",alignItems:"center",padding:`2px 4%`,borderTop:"1px solid "+color.border,
  background:color.surface,fontSize:font.size.sm,minHeight:26,
});
export const summary = style({display:"flex",alignItems:"center",gap:space.md,marginLeft:"auto",fontVariantNumeric:"tabular-nums"});
globalStyle(`button.${summary}`,{background:"transparent",border:"none",color:color.textMuted,padding:`2px ${space.xs}`});
globalStyle(summary+" b",{fontWeight:600,color:color.text});
export const period = style({ "@media": { [responsive.compact]: { display: "none" } } });
export const level = { ok:style({}), warn:style({color:color.gold}), full:style({color:color.danger}) };
