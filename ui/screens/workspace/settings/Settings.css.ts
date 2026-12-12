import { globalStyle, style } from "@vanilla-extract/css";
import { neutral, vars as v } from "../../../shared/tokens/theme.css";

// Same language as the sidebar: neutral surfaces, filled tint for the picked section, md radius.
const c = v.color, p = v.space, r = v.radius;
const tint = (color:string, amount:number) => `color-mix(in srgb, ${color} ${amount}%, transparent)`;

export const dialog = style({
  width:"min(720px,90vw)", height:"min(520px,85vh)", padding:0, display:"flex", flexDirection:"column",
  background:c.surface, color:c.text, border:`1px solid ${neutral.border}`, borderRadius:r.md, overflow:"hidden",
  selectors:{"&::backdrop":{background:`rgb(from ${c.bg} r g b / 0.76)`}},
});
export const header = style({
  display:"flex", alignItems:"center", gap:p.sm, padding:`${p.md} ${p.lg}`, borderBottom:`1px solid ${neutral.border}`,
});
globalStyle(`${header} strong`, {flex:1, fontSize:v.font.size.lg});
export const body = style({display:"flex", flex:1, minHeight:0});
export const nav = style({
  display:"flex", flexDirection:"column", gap:2, width:168, flex:"0 0 168px", padding:p.sm,
  borderRight:`1px solid ${neutral.border}`, background:`color-mix(in srgb, ${c.surface} 45%, ${c.bg})`,
});
globalStyle(`${nav} button`, {
  background:"transparent", border:"none", textAlign:"left", padding:`6px ${p.sm}`, borderRadius:r.md,
  color:c.textMuted, fontSize:v.font.size.sm,
});
globalStyle(`${nav} button:hover`, {background:tint(c.text, 6), color:c.text});
globalStyle(`${nav} button[aria-current=true]`, {background:tint(c.text, 9), color:c.text});
export const sections = style({flex:1, minWidth:0, overflowY:"auto", padding:`${p.sm} ${p.lg} ${p.lg}`});
export const section = style({paddingBlock:p.md, borderTop:`1px solid ${neutral.border}`, selectors:{"&:first-child":{borderTop:"none"}}});
globalStyle(`${section} > h3`, {
  margin:`0 0 ${p.sm}`, fontSize:11, fontWeight:600, letterSpacing:"0.08em", color:c.textMuted,
});
export const row = style({display:"flex", alignItems:"flex-start", gap:p.lg, paddingBlock:p.sm});
export const text = style({flex:1, minWidth:0, display:"flex", flexDirection:"column", gap:2});
globalStyle(`${text} > span`, {color:c.textMuted, fontSize:v.font.size.sm});
export const control = style({display:"flex", alignItems:"center", gap:p.xs, flex:"0 0 auto"});
globalStyle(`${control} input`, {width:"7em", textAlign:"right", fontVariantNumeric:"tabular-nums"});
export const segment = style({display:"flex"});
globalStyle(`${segment} > button:not(:first-child)`, {borderTopLeftRadius:0, borderBottomLeftRadius:0, marginLeft:-1});
globalStyle(`${segment} > button:not(:last-child)`, {borderTopRightRadius:0, borderBottomRightRadius:0});
export const note = style({color:c.textMuted, fontSize:v.font.size.sm});
export const error = style({color:c.danger, fontSize:v.font.size.sm});
export const problem = style({
  margin:`${p.sm} 0 0`, padding:p.sm, borderRadius:r.md, background:tint(c.gold, 12), color:c.gold, fontSize:v.font.size.sm,
});
