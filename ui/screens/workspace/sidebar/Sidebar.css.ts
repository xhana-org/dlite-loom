import { globalStyle, keyframes, style, type GlobalStyleRule } from "@vanilla-extract/css";
import { neutral, vars as v } from "../../../shared/tokens/theme.css";

// One radius scale: md for rows, chips and inputs; sm for the small icon targets inside them.
// Selection is a filled tint (plus a bar on the active workspace), never an outline.
const c = v.color, p = v.space, r = v.radius;
const tint = (color:string, amount:number) => `color-mix(in srgb, ${color} ${amount}%, transparent)`;
const hover = tint(c.text, 6), picked = tint(c.text, 9);
const ease = "120ms ease";

export const sidebar = style({
  display:"flex", flexDirection:"column", minHeight:0, overflow:"hidden",
  width:232, flex:"0 0 232px", borderRight:"1px solid " + neutral.border,
  background:`color-mix(in srgb, ${c.surface} 45%, ${c.bg})`, fontSize:v.font.size.sm, userSelect:"none",
  "@media":{"(max-width: 740px)":{display:"none"}},
});
/** Sidebar rules sit under `.sidebar` so they beat the workspace's global `button`/`input` look. */
const rule = (selector:string, props:GlobalStyleRule) => globalStyle(`${sidebar} ${selector}`, props);
const bare:GlobalStyleRule = {
  background:"transparent", border:"none", padding:0, margin:0, color:"inherit", font:"inherit",
  cursor:"pointer", borderRadius:r.sm, minWidth:0, outline:"none",
};

globalStyle(`${sidebar}${sidebar} :focus-visible`, {outline:"none"});

export const title = style({});
rule(title, {
  display:"flex", alignItems:"center", justifyContent:"space-between", height:40, flex:"0 0 auto",
  padding:`0 ${p.sm} 0 14px`, color:c.textMuted, fontSize:11, fontWeight:600, letterSpacing:"0.08em",
});
export const list = style({});
rule(list, {listStyle:"none", margin:0, padding:`0 0 ${p.md}`, overflowY:"auto", flex:1, minHeight:0});
export const workspace = style({});
rule(workspace, {paddingBlock:1});

export const head = style({});
rule(head, {
  position:"relative", display:"flex", alignItems:"center", gap:2, height:30, margin:`0 6px`,
  padding:`0 4px 0 2px`, borderRadius:r.md, color:c.textMuted, cursor:"pointer", transition:`background ${ease}`,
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
rule(fold, {...bare, display:"grid", placeItems:"center", width:20, height:20, flex:"0 0 auto", color:c.textMuted});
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
rule(tail, {position:"relative", display:"grid", placeItems:"center", width:22, height:22, flex:"0 0 auto"});
export const count = style({});
rule(count, {
  display:"flex", alignItems:"center", gap:4, color:c.textMuted, fontSize:11,
  fontVariantNumeric:"tabular-nums", transition:`opacity ${ease}`,
});
export const icon = style({});
rule(icon, {...bare, display:"grid", placeItems:"center", width:22, height:22, color:c.textMuted, transition:`background ${ease}, color ${ease}`});
rule(`${icon}:hover:enabled`, {background:hover, color:c.text});
rule(`${icon}:disabled`, {opacity:0.35, cursor:"default"});
rule(`${icon}:focus-visible`, {boxShadow:`inset 0 0 0 2px ${c.accent}`});
rule(`${tail} > ${icon}`, {position:"absolute", inset:0, opacity:0});
rule(`${head}:is(:hover,:focus-within) ${tail} > ${icon}`, {opacity:1});
rule(`${head}:is(:hover,:focus-within) ${tail} > ${icon}:disabled`, {opacity:0.35});
rule(`${head}:is(:hover,:focus-within) ${count}`, {opacity:0});

export const chips = style({});
rule(chips, {display:"flex", flexWrap:"wrap", gap:4, padding:`4px 10px 6px 30px`});
export const chip = style({});
rule(chip, {
  display:"inline-flex", alignItems:"center", gap:2, height:24, maxWidth:"100%", padding:`0 2px 0 8px`,
  borderRadius:r.md, color:c.textMuted, background:"transparent", boxShadow:`inset 0 0 0 1px ${neutral.border}`,
  cursor:"pointer", transition:`background ${ease}, color ${ease}, box-shadow ${ease}`,
});
rule(`${chip}:hover`, {background:hover, color:c.text});
rule(`${chip}[aria-selected=true]`, {color:c.text, background:hover});
rule(`${chip}[data-shown]`, {
  color:c.text, background:tint(c.mint, 14), boxShadow:`inset 0 0 0 1px ${tint(c.mint, 38)}`,
});
rule(`${chip}:has(button:focus-visible)`, {boxShadow:`inset 0 0 0 2px ${c.accent}`});
export const chipName = style({});
rule(chipName, {...bare, height:"100%", maxWidth:120, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", paddingRight:2});
export const close = style({});
rule(close, {...bare, display:"grid", placeItems:"center", width:18, height:18, flex:"0 0 auto", color:c.textMuted, opacity:0, transition:`opacity ${ease}, background ${ease}`});
rule(`${chip}:is(:hover,:focus-within) ${close}`, {opacity:1});
rule(`${close}:hover`, {background:tint(c.danger, 18), color:c.danger});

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
  border:"1px solid " + c.accent, borderRadius:r.md, padding:"0 6px", outline:"none",
  boxShadow:`0 0 0 3px ${tint(c.accent, 22)}`,
});
rule(`${chip} ${rename}`, {width:120, height:20, borderRadius:r.sm});
