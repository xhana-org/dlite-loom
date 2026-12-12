import { globalStyle, style } from "@vanilla-extract/css";
import { vars as v } from "../../../shared/tokens/theme.css";

const c = v.color, p = v.space;
const border = "1px solid " + c.border;
export const sidebar = style({
  display:"flex", flexDirection:"column", minHeight:0, overflow:"hidden",
  width:220, flex:"0 0 220px", borderRight:border, background:c.surface, fontSize:v.font.size.sm,
  "@media":{"(max-width: 740px)":{display:"none"}},
});
export const title = style({
  display:"flex", alignItems:"center", justifyContent:"space-between",
  padding:`${p.sm} ${p.sm} ${p.xs} ${p.md}`, color:c.textMuted, letterSpacing:"0.04em",
});
export const list = style({listStyle:"none", margin:0, padding:`0 0 ${p.md}`, overflowY:"auto", flex:1, minHeight:0});
export const workspace = style({paddingBlock:2});
export const head = style({display:"flex", alignItems:"center", gap:2, paddingInline:p.xs});
const bare = style({background:"transparent", border:"none", color:"inherit", cursor:"pointer"});
export const fold = style([bare, {width:20, padding:0, color:c.textMuted, flex:"0 0 auto"}]);
export const name = style([bare, {
  flex:1, minWidth:0, textAlign:"left", padding:`3px ${p.xs}`, borderRadius:v.radius.sm,
  overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", fontWeight:600,
}]);
globalStyle(`${workspace}[data-active] ${name}`, {color:c.mint});
globalStyle(`${name}:hover`, {background:c.raised});
export const count = style({color:c.textMuted, fontVariantNumeric:"tabular-nums", paddingInline:p.xs});
export const icon = style([bare, {
  padding:"0 6px", borderRadius:v.radius.sm, color:c.textMuted, flex:"0 0 auto",
  selectors:{"&:hover:not(:disabled)":{background:c.raised, color:c.text}, "&:disabled":{opacity:0.4, cursor:"default"}},
}]);
export const chips = style({display:"flex", flexWrap:"wrap", gap:4, padding:`2px ${p.sm} ${p.xs} 26px`});
export const chip = style({
  display:"inline-flex", alignItems:"center", maxWidth:"100%", border:border, borderRadius:999,
  background:c.bg, color:c.textMuted,
});
globalStyle(`${chip}[aria-selected=true]`, {color:c.text, borderColor:c.textMuted});
globalStyle(`${chip}[data-shown]`, {borderColor:c.mint, color:c.mint});
export const chipName = style([bare, {
  padding:`1px 2px 1px ${p.sm}`, maxWidth:120, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap",
}]);
export const close = style([bare, {
  padding:"0 6px 0 2px", opacity:0, color:c.textMuted,
  selectors:{"&:hover":{color:c.danger}, "&:focus-visible":{opacity:1}},
}]);
globalStyle(`${chip}:hover ${close}, ${chip}[data-shown] ${close}`, {opacity:1});
export const rename = style({
  flex:1, minWidth:0, width:"100%", font:"inherit", color:c.text, background:c.bg,
  border:"1px solid " + c.accent, borderRadius:v.radius.sm, padding:"1px 4px",
});
