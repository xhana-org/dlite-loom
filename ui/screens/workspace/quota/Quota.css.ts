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
export const dialog = style({
  width:"min(520px,85vw)",maxHeight:"85vh",overflowY:"auto",background:c.surface,color:c.text,
  padding:p.lg,border:`1px solid ${c.border}`,borderRadius:v.radius.md,
  selectors:{"&::backdrop":{background:`rgb(from ${c.bg} r g b / 0.76)`}},
});
export const header = style({display:"flex",gap:p.sm,alignItems:"center",marginBottom:p.md});
export const agent = style({borderTop:"1px solid "+c.border,paddingBlock:p.md});
export const agentHead = style({display:"flex",gap:p.sm,alignItems:"center",marginBottom:p.sm});
export const row = style({
  display:"grid",gridTemplateColumns:"minmax(7em,auto) 1fr 3.5em",gap:p.sm,alignItems:"center",
  fontSize:v.font.size.sm,fontVariantNumeric:"tabular-nums",paddingBlock:2,
});
export const track = style({height:6,borderRadius:3,background:c.bg,overflow:"hidden"});
export const fill = style({height:"100%",background:c.mint});
globalStyle(`${fill}.${level.warn}`,{background:c.gold});
globalStyle(`${fill}.${level.full}`,{background:c.danger});
export const reset = style({gridColumn:"1 / -1",color:c.textMuted,fontSize:"0.75em",marginTop:-2});
