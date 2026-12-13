import { globalStyle, type GlobalStyleRule } from "@vanilla-extract/css";
import { vars as v } from "../tokens/theme.css";

const { color:c, control:u, space:p, radius:r } = v;
const field = "select[data-dropdown]";
const quiet = field + ":is([data-dropdown=quiet],[data-dropdown=inline])";
const touch = "(pointer: coarse)";
const desktop = "(hover: hover) and (pointer: fine)";
const customizable = "(appearance: base-select) and selector(select::picker(select))";

globalStyle(field, {
  minWidth:0, maxWidth:"100%", minHeight:u.target, padding:`${p.tight} ${p.inset}`,
  fontFamily:v.font.family.ui, fontSize:v.font.size.sm, fontWeight:500, lineHeight:1.4,
  color:c.text, background:c.raised, colorScheme:"dark", cursor:"pointer",
  border:`${u.stroke} solid ${u.line}`, borderRadius:u.radius,
  textOverflow:"ellipsis", whiteSpace:"nowrap", touchAction:"manipulation",
  transition:`color ${u.duration}, background-color ${u.duration}`,
  "@media":{[touch]:{minHeight:u.touchTarget,fontSize:`max(1rem, ${v.font.size.sm})`}},
});
globalStyle(quiet, {
  fieldSizing:"content", border:"none", background:"transparent", color:c.text,
  paddingInline:p.sm, borderRadius:r.pill,
});
globalStyle(field+"[data-dropdown=inline]", {
  paddingInline:p.xs, fontSize:"inherit", fontWeight:600,
  "@media":{[desktop]:{minHeight:u.compact,paddingBlock:p.hair}},
});
globalStyle(field+":enabled:hover", {"@media":{[desktop]:{backgroundColor:u.hover}}});
globalStyle(field+":disabled", {color:c.textMuted,cursor:"default",opacity:1});
globalStyle(field+":focus-visible", {outline:`${u.ring} solid ${c.textMuted}`,outlineOffset:p.hair});
globalStyle(field+" option", {color:c.text,backgroundColor:c.raised});
globalStyle(field+" option:disabled", {color:c.textMuted});

// Keep the system picker on touch devices and webviews without customizable selects.
const appearance = "base-select" as GlobalStyleRule["appearance"];
const enhanced = (selector:string, styles:GlobalStyleRule) =>
  globalStyle(selector, {"@supports":{[customizable]:{"@media":{[desktop]:styles}}}});
enhanced(field, {appearance,alignItems:"center",gap:p.tight});
enhanced(field+"::picker(select)", {
  appearance,marginBlock:p.xs,padding:p.xs,overflowY:"auto",
  maxHeight:u.dropdownHeight,maxWidth:u.dropdownWidth,
  color:c.text,background:c.raised,border:`${u.stroke} solid ${u.line}`,
  borderRadius:u.radius,boxShadow:u.shadow,scrollbarWidth:"thin",overscrollBehavior:"contain",
});
enhanced(field+"::picker-icon", {
  content:'""',width:p.tight,height:p.tight,flexShrink:0,marginInline:p.xs,marginBottom:p.hair,
  borderRight:`${u.stroke} solid currentColor`,borderBottom:`${u.stroke} solid currentColor`,
  transform:"rotate(45deg)",color:c.textMuted,transition:`transform ${u.duration}`,
});
enhanced(field+":open::picker-icon", {transform:"rotate(225deg)"});
enhanced(field+" option", {
  minHeight:u.target,padding:`${p.tight} ${p.inset}`,gap:p.sm,borderRadius:r.md,
  whiteSpace:"normal",overflowWrap:"anywhere",backgroundColor:"transparent",
});
enhanced(field+" option:checked", {color:u.focus,backgroundColor:u.active});
enhanced(field+" option:enabled:is(:hover,:focus-visible)", {backgroundColor:u.hover});
enhanced(field+" option::checkmark", {order:1,marginInlineStart:"auto",color:c.mint});
