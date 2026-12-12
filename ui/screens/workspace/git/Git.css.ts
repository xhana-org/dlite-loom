import { globalStyle, style, styleVariants } from "@vanilla-extract/css";
import { vars as v } from "../../../shared/tokens/theme.css";

const c = v.color, p = v.space, border = "1px solid " + c.border;
export const screen = style({display:"flex",flexDirection:"column",height:"100%",minHeight:0,background:c.bg});
export const settings = style({
  display:"grid",gridTemplateColumns:"auto minmax(0,1fr)",gap:`${p.sm} ${p.md}`,alignItems:"center",
  padding:`${p.md} 4%`,borderBottom:border,background:c.surface,fontSize:v.font.size.sm,
});
globalStyle(settings+" > label",{color:c.textMuted,whiteSpace:"nowrap"});
export const row = style({display:"flex",gap:p.sm,alignItems:"center",flexWrap:"wrap",minWidth:0});
export const path = style({fontFamily:v.font.family.mono,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",minWidth:0,flex:"0 1 auto"});
export const track = style({color:c.textMuted,fontVariantNumeric:"tabular-nums"});
export const notice = style({margin:`${p.sm} 4% 0`,padding:`${p.sm} ${p.md}`,border:`1px solid ${c.danger}`,borderRadius:v.radius.sm,
  color:c.danger,whiteSpace:"pre-wrap",fontFamily:v.font.family.mono,fontSize:v.font.size.sm,display:"flex",gap:p.sm});
export const stack = style({overflow:"auto",flex:1,padding:`${p.md} 4% ${p.lg}`,display:"flex",flexDirection:"column",gap:6,scrollbarGutter:"stable"});
export const empty = style({color:c.textMuted,padding:p.md});

/** A floor of the stack: the gutter shows its floor number, the card its change set. */
export const floor = style({display:"grid",gridTemplateColumns:"2.5em minmax(0,1fr)",gap:p.sm,alignItems:"start"});
export const level = style({color:c.textMuted,textAlign:"right",fontVariantNumeric:"tabular-nums",paddingTop:9,fontSize:v.font.size.sm});
export const card = style({border,borderRadius:v.radius.md,background:c.surface,borderLeftWidth:4,minWidth:0,
  boxShadow:"0 3px 0 -1px "+c.border});
export const tone = styleVariants({
  unstaged:{borderLeftColor:c.gold}, staged:{borderLeftColor:c.mint}, commit:{borderLeftColor:c.accent},
});
export const head = style({display:"flex",gap:p.sm,alignItems:"center",width:"100%",textAlign:"left",
  padding:`${p.sm} ${p.md}`,background:"transparent",border:"none",color:c.text,cursor:"pointer",minWidth:0});
export const badge = style({fontFamily:v.font.family.mono,fontSize:"0.8em",padding:"1px 6px",borderRadius:v.radius.sm,background:c.bg,color:c.textMuted,flex:"none"});
export const title = style({flex:1,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",minWidth:0});
export const meta = style({color:c.textMuted,fontSize:v.font.size.sm,fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"});
export const plus = style({color:c.mint});
export const minus = style({color:c.danger});
export const files = style({borderTop:border,padding:`${p.xs} 0`});
export const file = style({display:"flex",gap:p.sm,alignItems:"center",width:"100%",textAlign:"left",background:"transparent",border:"none",
  color:c.text,padding:`3px ${p.md}`,cursor:"pointer",fontSize:v.font.size.sm,minWidth:0});
globalStyle(file+":hover",{background:c.raised});
export const letter = style({fontFamily:v.font.family.mono,width:"1.2em",textAlign:"center",flex:"none"});
export const letterTone = styleVariants({
  added:{color:c.mint}, untracked:{color:c.mint}, deleted:{color:c.danger}, unmerged:{color:c.danger},
  modified:{color:c.gold}, renamed:{color:c.violet}, copied:{color:c.violet}, type:{color:c.gold},
});
export const filePath = style({flex:1,fontFamily:v.font.family.mono,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",minWidth:0});
export const patch = style({margin:`2px ${p.md} ${p.sm}`,border,borderRadius:v.radius.sm,background:c.bg,overflowX:"auto",
  fontFamily:v.font.family.mono,fontSize:"0.8rem",lineHeight:1.45});
export const hunkHead = style({color:c.violet,background:c.raised,padding:`2px ${p.sm}`,whiteSpace:"pre"});
export const line = style({display:"grid",gridTemplateColumns:"3.5em 3.5em 1.2em max-content",whiteSpace:"pre",minWidth:"100%"});
globalStyle(line+" > span:nth-child(-n+2)",{color:c.textMuted,textAlign:"right",paddingRight:6,userSelect:"none"});
export const lineTone = styleVariants({
  context:{}, added:{background:`rgb(from ${c.mint} r g b / 0.12)`}, removed:{background:`rgb(from ${c.danger} r g b / 0.12)`},
  "no-newline":{color:c.textMuted,fontStyle:"italic"},
});
export const note = style({color:c.textMuted,padding:`${p.xs} ${p.md}`,fontSize:v.font.size.sm});
export const base = style([floor,{}]);
export const baseCard = style({border:`1px dashed ${c.border}`,borderRadius:v.radius.md,padding:`${p.sm} ${p.md}`,color:c.textMuted,fontSize:v.font.size.sm});
