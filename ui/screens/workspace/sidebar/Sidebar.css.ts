import { globalStyle, keyframes, style, type GlobalStyleRule } from "@vanilla-extract/css";
import { neutral, vars as v } from "../../../shared/tokens/theme.css";

// Selection is a filled tint (plus a bar on the active workspace), never an outline.
const c = v.color, p = v.space, r = v.radius;
const tint = (color:string, amount:number) => `color-mix(in srgb, ${color} ${amount}%, transparent)`;
const hover = tint(c.text, 6), picked = tint(c.text, 9);
const ease = "120ms ease";

export const sidebar = style({
  display:"flex", flexDirection:"column", minHeight:0, overflow:"hidden",
  width:v.control.sidebar, flex:`0 0 ${v.control.sidebar}`, borderRight:"1px solid " + neutral.border,
  background:`color-mix(in srgb, ${c.surface} 45%, ${c.bg})`, fontSize:v.font.size.sm, userSelect:"none",
  "@media":{"(max-width: 740px)":{display:"none"}},
});
/** Sidebar rules sit under `.sidebar` so they beat the workspace's global `button`/`input` look. */
const rule = (selector:string, props:GlobalStyleRule) => globalStyle(`${sidebar} ${selector}`, props);
const bare:GlobalStyleRule = {
  background:"transparent", border:"none", padding:0, margin:0, color:"inherit", font:"inherit",
  cursor:"pointer", borderRadius:r.pill, minWidth:0, outline:"none",
};

globalStyle(`${sidebar}${sidebar} :focus-visible`, {outline:"none"});

export const title = style({});
rule(title, {
  display:"flex", alignItems:"center", justifyContent:"space-between", height:40, flex:"0 0 auto",
  padding:`0 ${p.sm} 0 14px`, color:c.textMuted, fontSize:v.font.size.sm, fontWeight:600, letterSpacing:"0.08em",
});
export const list = style({});
rule(list, {listStyle:"none", margin:0, padding:`0 0 ${p.md}`, overflowY:"auto", flex:1, minHeight:0});
export const workspace = style({});
rule(workspace, {paddingBlock:1});

export const head = style({});
rule(head, {
  position:"relative", display:"flex", alignItems:"center", gap:2, height:v.control.target, margin:`0 ${p.tight}`,
  padding:`0 ${p.xs} 0 ${p.hair}`, borderRadius:v.control.radius, color:c.textMuted, cursor:"pointer", transition:`background ${ease}`,
});
rule(`${head}:hover`, {background:hover, color:c.text});
rule(`${workspace}[data-active] > ${head}`, {background:picked, color:c.text});
rule(`${head}::before`, {
  content:'""', position:"absolute", left:0, top:"50%", width:3, height:14, marginTop:-7,
  borderRadius:2, background:c.mint, opacity:0, transition:`opacity ${ease}`,
});
rule(`${workspace}[data-active] > ${head}::before`, {opacity:1});
rule(`${head}:has(button:focus-visible)`, {boxShadow:`inset 0 0 0 2px ${c.accent}`});

export const fold = style({});
rule(fold, {...bare, display:"grid", placeItems:"center", width:v.control.compact, height:v.control.compact, flex:"0 0 auto", color:c.textMuted});
rule(`${fold}:hover`, {color:c.text});
rule(`${fold} svg`, {transition:`transform ${ease}`});
rule(`${fold}[aria-expanded=true] svg`, {transform:"rotate(90deg)"});

export const name = style({});
rule(name, {
  ...bare, flex:1, height:"100%", textAlign:"left", paddingInline:2,
  overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", fontWeight:600, letterSpacing:"-0.005em",
});

/** Right slot of a workspace row: the tab count, swapped for ＋ while the row is hovered or focused. */
export const tail = style({});
rule(tail, {position:"relative", display:"grid", placeItems:"center", width:v.control.compact, height:v.control.compact, flex:"0 0 auto"});
export const count = style({});
rule(count, {
  display:"flex", alignItems:"center", gap:4, color:c.textMuted, fontSize:v.font.size.sm,
  fontVariantNumeric:"tabular-nums", transition:`opacity ${ease}`,
});
export const icon = style({});
rule(icon, {...bare, display:"grid", placeItems:"center", width:v.control.compact, height:v.control.compact, color:c.textMuted, transition:`background ${ease}, color ${ease}`});
rule(`${icon}:hover:enabled`, {background:hover, color:c.text});
rule(`${icon}:disabled`, {opacity:0.35, cursor:"default"});
rule(`${icon}:focus-visible`, {boxShadow:`inset 0 0 0 2px ${c.accent}`});
rule(`${tail} > ${icon}`, {position:"absolute", inset:0, opacity:0});
rule(`${head}:is(:hover,:focus-within) ${tail} > ${icon}`, {opacity:1});
rule(`${head}:is(:hover,:focus-within) ${tail} > ${icon}:disabled`, {opacity:0.35});
rule(`${head}:is(:hover,:focus-within) ${count}`, {opacity:0});

export const chips = style({});
rule(chips, {
  display:"flex",flexDirection:"column",listStyle:"none",gap:p.hair,margin:0,
  padding:`${p.xs} ${p.sm} ${p.md} ${p.lg}`,
});
export const chip = style({});
rule(chip, {
  position:"relative", display:"flex", alignItems:"center", gap:p.hair,
  minHeight:v.control.terminalRow, padding:`0 ${p.tight}`, borderRadius:v.control.radius,
  color:c.textMuted, cursor:"pointer", transition:`background ${ease}, color ${ease}`,
});
rule(`${chip}[data-worker]`, {marginLeft:v.control.target,minHeight:v.control.target});
rule(`${chip}[data-worker]::before`, {
  content:'""',position:"absolute",left:`calc(-1 * ${v.control.icon})`,top:`calc(-1 * ${p.hair})`,
  height:"50%",width:p.md,borderLeft:`${v.control.stroke} solid ${v.control.line}`,
  borderBottom:`${v.control.stroke} solid ${v.control.line}`,borderBottomLeftRadius:r.md,
});
rule(`${chip}[data-worker]:has(+ [data-worker])::after`, {
  content:'""',position:"absolute",left:`calc(-1 * ${v.control.icon})`,insetBlock:0,
  width:v.control.stroke,background:v.control.line,
});
rule(`${chip}:hover`, {background:hover,color:c.text});
rule(`${chip}[data-branch]`, {color:v.control.focus,background:tint(c.mint,7)});
rule(`${chip}[data-shown]`, {color:v.control.focus,background:v.control.active});
rule(`${chip}:has(button:focus-visible)`, {boxShadow:`inset 0 0 0 ${v.control.ring} ${c.accent}`});
export const glyph = style({});
rule(glyph,{display:"grid",placeItems:"center",width:v.control.compact,flexShrink:0});
rule(`${glyph} svg`,{width:v.control.icon,height:v.control.icon});
export const chipName = style({});
rule(chipName, {...bare,flex:1,textAlign:"left",fontSize:v.font.size.md,fontWeight:500,
  overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",paddingBlock:p.tight});
rule(`${chip}[data-worker] ${chipName}`,{fontSize:v.font.size.sm});
export const close = style({});
rule(close, {...bare,display:"grid",placeItems:"center",width:v.control.compact,height:v.control.compact,
  flexShrink:0,color:c.textMuted,opacity:0,transition:`opacity ${ease}, background ${ease}`});
rule(`${chip}:is(:hover,:focus-within) ${close}`, {opacity:1});
rule(`${close}:hover`, {background:tint(c.danger,18), color:c.danger});
rule(`${chip} ${icon}`,{flexShrink:0});

/** Activity dot: an agent working, asking, or done while the tab was out of sight. */
const pulse = keyframes({"0%, 100%":{opacity:1}, "50%":{opacity:0.35}});
export const dot = style({});
rule(dot, {width:6, height:6, borderRadius:"50%", flex:"0 0 auto", marginRight:4, background:c.textMuted});
rule(`${dot}[data-state=busy]`, {background:c.accent, animation:`${pulse} 1.4s ease-in-out infinite`});
rule(`${dot}[data-state=choice]`, {background:c.gold});
rule(`${dot}[data-state=done]`, {background:c.mint});
globalStyle(`${sidebar} ${dot}`, {"@media":{"(prefers-reduced-motion: reduce)":{animation:"none"}}});

export const rename = style({});
rule(rename, {
  flex:1, minWidth:0, width:"100%", height:22, font:"inherit", fontWeight:"inherit", color:c.text, background:c.bg,
  border:"1px solid " + c.accent, borderRadius:v.control.radius, padding:"0 6px", outline:"none",
  boxShadow:`0 0 0 3px ${tint(c.accent, 22)}`,
});
rule(`${chip} ${rename}`, {height:v.control.target, borderRadius:r.pill});
