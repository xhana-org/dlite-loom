import { globalStyle, style } from "@vanilla-extract/css";
import { vars as v } from "../../../shared/tokens/theme.css";

const c = v.color, p = v.space;
export const bar = style({
  display:"flex",alignItems:"center",padding:`2px 4%`,borderTop:"1px solid "+c.border,
  background:c.surface,fontSize:v.font.size.sm,minHeight:26,
});
export const summary = style({display:"flex",alignItems:"center",gap:p.md,marginLeft:"auto",fontVariantNumeric:"tabular-nums"});
globalStyle(`button.${summary}`,{background:"transparent",border:"none",color:c.textMuted,padding:`2px ${p.xs}`});
globalStyle(summary+" b",{fontWeight:600,color:c.text});
export const level = { ok:style({}), warn:style({color:c.gold}), full:style({color:c.danger}) };
