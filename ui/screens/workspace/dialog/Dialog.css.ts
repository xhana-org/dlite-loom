import { globalStyle, style } from "@vanilla-extract/css";
import { neutral, vars as v } from "../../../shared/tokens/theme.css";

// 모든 다이얼로그의 한 벌 모양 — 사이드바와 같은 말투: 중립 표면, 고른 목차는 옅은 채움, md 모서리.
const c = v.color, p = v.space, r = v.radius;
const tint = (color:string, amount:number) => `color-mix(in srgb, ${color} ${amount}%, transparent)`;

const base = {
  padding:0, display:"flex", flexDirection:"column", background:c.surface, color:c.text,
  border:`1px solid ${neutral.border}`, borderRadius:r.panel, boxShadow:v.control.shadow, overflow:"hidden",
  selectors:{"&::backdrop":{background:`rgb(from ${c.bg} r g b / 0.76)`}},
} as const;
export const wide = style({...base, width:"min(720px,90vw)", height:"min(520px,85vh)"});
export const narrow = style({...base, width:"min(520px,85vw)", maxHeight:"85vh"});

export const header = style({
  display:"flex", alignItems:"center", gap:p.sm, padding:`${p.md} ${p.lg}`, borderBottom:`1px solid ${neutral.border}`,
});
globalStyle(`${header} > strong`, {flex:1, fontSize:v.font.size.lg});
export const body = style({display:"flex", flex:1, minHeight:0});
export const nav = style({
  display:"flex", flexDirection:"column", gap:2, width:168, flex:"0 0 168px", padding:p.sm,
  borderRight:`1px solid ${neutral.border}`, background:`color-mix(in srgb, ${c.surface} 45%, ${c.bg})`,
});
globalStyle(`${nav} button`, {
  background:"transparent", border:"none", textAlign:"left", padding:`6px ${p.sm}`, borderRadius:r.pill,
  color:c.textMuted, fontSize:v.font.size.sm,
});
globalStyle(`${nav} button:hover`, {background:tint(c.text, 6), color:c.text});
globalStyle(`${nav} button[aria-current=true]`, {background:v.control.active, color:v.control.focus});
export const sections = style({flex:1, minWidth:0, overflowY:"auto", padding:`${p.sm} ${p.lg} ${p.lg}`});
export const section = style({paddingBlock:p.md, borderTop:`1px solid ${neutral.border}`, selectors:{"&:first-child":{borderTop:"none"}}});
export const sectionHead = style({display:"flex", alignItems:"center", gap:p.sm, marginBottom:p.sm});
globalStyle(`${sectionHead} > h3`, {flex:1, margin:0, fontSize:v.font.size.md, fontWeight:600});
// 넓은 창의 섹션 제목은 목차와 겹치므로 작은 머리글로 낮춘다.
globalStyle(`${wide} ${sectionHead} > h3`, {fontSize:11, letterSpacing:"0.08em", color:c.textMuted});
export const footer = style({
  display:"flex", justifyContent:"flex-end", gap:p.sm, padding:`${p.md} ${p.lg}`, borderTop:`1px solid ${neutral.border}`,
});
export const primary = style({});
globalStyle(`button.${primary}:enabled`,{background:c.mint,color:v.control.ink,borderColor:c.mint});
globalStyle(`button.${primary}:enabled:hover`,{background:v.control.focus});

export const row = style({display:"flex", alignItems:"flex-start", gap:p.lg, paddingBlock:p.sm});
export const text = style({flex:1, minWidth:0, display:"flex", flexDirection:"column", gap:2});
globalStyle(`${text} > span`, {color:c.textMuted, fontSize:v.font.size.sm});
export const control = style({display:"flex", alignItems:"center", gap:p.xs, flex:"0 0 auto"});
globalStyle(`${control} input`, {width:"7em", textAlign:"right", fontVariantNumeric:"tabular-nums"});
export const select = style({flex:"0 1 22em", minWidth:"10em", maxWidth:"60%"});
export const stack = style({display:"flex", flexDirection:"column", alignItems:"flex-end", gap:2});
export const muted = style({color:c.textMuted, fontSize:v.font.size.sm, margin:0});
export const danger = style({color:c.danger, fontSize:v.font.size.sm, margin:0});
export const warn = style({
  margin:`${p.sm} 0 0`, padding:p.sm, borderRadius:r.md, background:tint(c.gold, 12), color:c.gold, fontSize:v.font.size.sm,
});

export const level = { ok:style({}), warn:style({color:c.gold}), full:style({color:c.danger}) };
export const meter = style({
  display:"grid", gridTemplateColumns:"minmax(7em,auto) 1fr 3.5em", gap:p.sm, alignItems:"center",
  fontSize:v.font.size.sm, fontVariantNumeric:"tabular-nums", paddingBlock:2,
});
export const track = style({height:6, borderRadius:3, background:c.bg, overflow:"hidden"});
export const fill = style({height:"100%", background:c.mint});
globalStyle(`${fill}.${level.warn}`, {background:c.gold});
globalStyle(`${fill}.${level.full}`, {background:c.danger});
export const meterAside = style({gridColumn:"1 / -1", color:c.textMuted, fontSize:"0.75em", marginTop:-2});
export const picture = style({display:"block", width:"min(220px,60vw)", aspectRatio:"1", margin:`${p.sm} auto`, borderRadius:r.sm});

/** 한 줄 글 칸(주소 등). */
export const textInput = style({width:"16em", minWidth:0});
