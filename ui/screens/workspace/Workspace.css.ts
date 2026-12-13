import { globalStyle, style } from "@vanilla-extract/css";
import { accessible, charcoal, neutral, vars as v } from "../../shared/tokens/theme.css";

const c = v.color,
  p = v.space;
const mobile = "@media";
const narrow = "(max-width: 740px)";
const border = "1px solid " + c.border;
export const layout = style({
  height: "100%", display: "flex", flexDirection: "column",
});
export const scroll = style({overflow:"auto",flex:1,minWidth:0});
/** Sidebar beside the screens. */
export const panes = style({display:"flex",flex:1,minHeight:0});
export const noTab = style({
  height:"100%",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:p.sm,color:c.textMuted,
});
export const nav = style({
  display:"flex",alignItems:"center",padding:`${p.sm} ${p.lg}`,gap:p.xs,
  flexWrap:"wrap",borderBottom:border,background:c.surface,
});
globalStyle(nav+" strong",{display:"inline-flex",alignItems:"center",gap:p.sm,fontSize:v.font.size.lg,letterSpacing:"-0.035em",marginRight:p.lg,color:c.text});
export const studio = style({
  display:"grid",height:"100%",gridTemplateColumns:"var(--board, 50%) 0 minmax(0,1fr)",background:c.border,
  [mobile]:{[narrow]:{height:"auto",gridTemplateColumns:"minmax(0,1fr)",gridTemplateRows:"auto 60vh"}},
});
const panel = style({display:"flex",flexDirection:"column",minHeight:0,minWidth:0,background:c.bg});
export const board = style({position:"relative",overflow:"hidden",display:"flex",flexDirection:"column",minHeight:0,minWidth:0});
export const graph = style([panel,{flex:1,[mobile]:{[narrow]:{flex:"0 0 70vh"}}}]);
export const editor = style([panel,{overflow:"hidden"}]);
export const divider = style({touchAction:"none",userSelect:"none",zIndex:2,
  position:"relative",[mobile]:{[narrow]:{display:"none"}}});
globalStyle(layout+" button."+divider,{
  padding:0,cursor:"col-resize",color:neutral.text,background:"transparent",border:"none",
  borderRadius:0,width:14,marginLeft:-7,alignItems:"center",justifyContent:"center",
});
globalStyle(divider+"::before",{
  content:'""',position:"absolute",insetBlock:0,left:"50%",width:1,background:neutral.border,
  transition:"background 140ms ease",
});
globalStyle(divider+":hover::before",{background:neutral.muted});
globalStyle(layout+" button."+divider+"[data-edge]:not([data-edge=''])",{
  width:"100%",marginLeft:0,display:"flex",background:neutral.border,cursor:"pointer",
  transition:"background 140ms ease",
  "@media":{[narrow]:{display:"none"}},
});
globalStyle(layout+" button."+divider+"[data-edge]:not([data-edge='']):hover",{background:neutral.muted,color:c.bg});
globalStyle(divider+"[data-edge]:not([data-edge=''])::before",{display:"none"});
globalStyle(studio+"[data-collapsed=left]",{"@media":{"(min-width: 741px)":{gridTemplateColumns:"0 32px minmax(0,1fr)"}}});
globalStyle(studio+"[data-collapsed=right]",{"@media":{"(min-width: 741px)":{gridTemplateColumns:"minmax(0,1fr) 32px 0"}}});
globalStyle(studio+"[data-collapsed=left] "+board+", "+studio+"[data-collapsed=right] "+editor,{
  "@media":{"(min-width: 741px)":{visibility:"hidden"}},
});
const slide = "240ms cubic-bezier(.22,.8,.22,1)";
export const horizontalBar = style({
  position:"relative",zIndex:2,userSelect:"none",touchAction:"none",flex:"0 0 14px",
  marginBlock:-7,display:"grid",placeItems:"center",
  "::before":{
    content:'""',position:"absolute",insetInline:0,height:1,top:"50%",background:neutral.border,
  },
});
globalStyle(layout+" "+horizontalBar+"[data-edge]",{
  padding:0,minHeight:0,border:0,borderRadius:0,cursor:"row-resize",background:"transparent",
  transition:"flex-basis "+slide+", margin "+slide+", background 150ms ease",
});
globalStyle(horizontalBar+":hover::before",{background:neutral.muted});
globalStyle(layout+" "+horizontalBar+"[data-edge=bottom]",{
  flexBasis:32,marginBlock:0,background:neutral.border,color:neutral.text,cursor:"pointer",
});
globalStyle(horizontalBar+"[data-edge=bottom]::before",{display:"none"});
globalStyle(layout+" "+horizontalBar+"[data-edge=bottom]:hover",{
  background:neutral.muted,color:c.bg,
});
export const side = style({
  display:"grid",gridTemplateRows:"minmax(0,1fr)",minHeight:0,minWidth:0,overflow:"hidden",
  flex:"0 0 calc(100% - var(--graph, 55%))",background:c.surface,
  transition:"flex-basis "+slide,
  [mobile]:{[narrow]:{flex:"0 0 auto",gridTemplateRows:"1fr",transition:"grid-template-rows "+slide}},
});
export const sideScroll = style({
  minHeight:0,minWidth:0,overflow:"auto",scrollbarGutter:"stable",overscrollBehavior:"contain",
  [mobile]:{[narrow]:{overflow:"hidden",scrollbarGutter:"auto",overscrollBehavior:"auto"}},
});
globalStyle(board+"[data-collapsed=bottom] "+side,{
  flexBasis:0,
  "@media":{[narrow]:{flexBasis:"auto",gridTemplateRows:"0fr"}},
});
for (const pane of [side,horizontalBar]) {
  globalStyle(layout+" "+board+"[data-resizing=true] > "+pane,{transition:"none"});
  globalStyle(layout+" "+board+" > "+pane,{
    "@media":{"(prefers-reduced-motion: reduce)":{transition:"none"}},
  });
}
export const paper = style({
  flex:1,minHeight:0,overflowY:"auto",padding:"18px 24px 50px",lineHeight:1.9,
  whiteSpace:"pre-wrap",overflowWrap:"anywhere",caretColor:c.text,userSelect:"text",
});
export const chip = style({display:"inline",boxDecorationBreak:"clone"});
export const binding = style({color:neutral.text,background:neutral.raised,borderRadius:v.radius.sm,boxDecorationBreak:"clone"});
export const bar = style({
  display: "flex",
  alignItems: "center",
  gap: p.sm,
  padding: p.md,
  flexWrap: "wrap",
  background: c.surface,
  borderBottom: `1px solid ${c.border}`,
});
export const grow = style({
  flex: 1,
  minWidth: 0,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
});
export const muted = style({ color: c.textMuted, fontSize: v.font.size.sm });
globalStyle(`${layout} :is(button,input,select,textarea):where(:not([data-dropdown]))`, {
  font: "inherit",
  color: c.text,
  background: c.bg,
  border: `1px solid ${c.border}`,
  padding: p.sm,
  borderRadius: v.radius.sm,
  minWidth: 0,
});
globalStyle(`${layout} button`, {
  background: c.raised,
  cursor: "pointer",
  fontSize: v.font.size.sm,
  whiteSpace: "nowrap",
});
globalStyle(`${layout} button:hover:enabled`, { borderColor: c.accent });
globalStyle(`${layout} button:disabled`, { cursor: "default", opacity: 0.4 });
globalStyle(`${layout} button[aria-pressed=true]`, {
  background: c.selected,
  borderColor: c.accent,
  color: c.accent,
});
globalStyle(`${layout} :focus-visible:where(:not([data-dropdown]))`, {
  outline: `2px solid ${c.accent}`,
  outlineOffset: -2,
});
globalStyle(`${layout} *`, {
  scrollbarColor: `${c.border} transparent`,
  scrollbarWidth: "thin",
});

globalStyle(layout+" "+chip,{
  color:c.text,borderRadius:24,background:c.bg,border:"1px solid "+c.border,
  padding:"2px 8px",fontSize:v.font.size.sm,maxWidth:"100%",width:"auto",fieldSizing:"content",
});

export const block = style({
  display:"block",padding:p.md,marginBlock:p.sm,border:"1px solid "+neutral.border,
  borderRadius:v.radius.md,background:neutral.surface,color:neutral.text,cursor:"text",userSelect:"text",
  "::before":{content:"attr(data-label)",display:"block",color:neutral.muted,fontSize:v.font.size.sm},
});
globalStyle(block+"[hidden]",{display:"none"});

export const body = style({minHeight:"50%",outline:"none",paddingLeft:p.xs});
globalStyle(body+" > [data-sortable]",{position:"relative"});
globalStyle(body+"[data-dragging]",{userSelect:"none",cursor:"grabbing"});
globalStyle(body+" > [data-moving]",{opacity:0.42});
globalStyle(body+" > [data-drop=before]",{boxShadow:"0 -2px 0 "+neutral.text});
globalStyle(body+" > [data-drop=after]",{boxShadow:"0 2px 0 "+neutral.text});
export const metadata = style({display:"grid",gap:p.xs,marginTop:0,marginBottom:p.md});
globalStyle(layout+" "+body+":focus-visible",{outline:"none"});

export const blockItem = style({
  display:"block",padding:p.sm,marginTop:p.xs,color:neutral.text,background:neutral.raised,
  borderRadius:v.radius.sm,whiteSpace:"pre-wrap",
  ":hover":{background:neutral.border},
});

export const paragraph = style({
  display:"block",minHeight:"1.5em",borderRadius:v.radius.sm,
  ":hover":{background:neutral.surface},
});

const u = v.control;
export const sessionPane = style({vars:charcoal,background:c.bg,color:c.text,height:"100%"});
globalStyle(`${nav}, ${side}, ${editor}, [data-appearance], ${layout} dialog, ${layout} [role=tooltip], ${layout} > footer`,{vars:charcoal});
globalStyle(`${editor}, ${side}, ${nav}`,{color:c.text});
const scope = `:where(:not(${graph}, ${graph} *, [role=menu], [role=menu] *, ${divider}, ${horizontalBar}))`;
const button = `${layout} button${scope}`;
const line = `${u.stroke} solid ${u.line}`;
globalStyle(`${layout} :is(input,textarea)${scope}`,{border:line,borderRadius:u.radius,colorScheme:"dark",accentColor:c.mint});
globalStyle(`${layout} input[type=checkbox]${scope}`,{
  margin:0,padding:0,width:u.check,height:u.check,flexShrink:0,cursor:"pointer",verticalAlign:"middle",
});
globalStyle(button,{
  border:line,borderRadius:v.radius.pill,fontWeight:500,padding:`${p.tight} ${p.inset}`,
  transition:`background-color ${u.duration}, border-color ${u.duration}, color ${u.duration}`,
});
globalStyle(button+" > svg.lucide",{
  width:u.icon,height:u.icon,verticalAlign:"middle",pointerEvents:"none",flexShrink:0,
});
globalStyle(button+":where(:enabled:hover)",{backgroundColor:u.hover,borderColor:c.textMuted});
globalStyle(button+":where(:enabled:active)",{borderColor:u.focus});
globalStyle(button+"[aria-pressed=true]",{color:u.focus,background:u.active,borderColor:c.mint});
globalStyle(`${layout} :is(button,input,textarea,summary,a)${scope}:focus-visible`,{
  outline:`${u.ring} solid ${u.focus}`,outlineOffset:p.hair,
});
globalStyle(button+"[aria-pressed=true]:focus-visible",{outlineOffset:p.hair});
globalStyle(nav+" strong svg",{color:c.mint,width:u.icon,height:u.icon,pointerEvents:"none"});
globalStyle(`${layout} ${nav} button`,{
  display:"inline-flex",alignItems:"center",justifyContent:"center",gap:p.tight,borderRadius:v.radius.pill,paddingInline:p.md,
  minHeight:u.target,background:"transparent",borderColor:"transparent",color:c.textMuted,
});
globalStyle(`${layout} ${nav} button:hover:enabled`,{background:u.hover,color:c.text});
globalStyle(`${layout} ${nav} button[aria-pressed=true]`,{
  background:c.mint,color:u.ink,fontWeight:650,
});
globalStyle(`${nav} input + button`,{marginInlineStart:"auto"});
globalStyle(`${layout} ${nav} button[aria-label]`,{width:u.target,padding:0});
globalStyle(`${layout} ${nav} button[data-close]:enabled:hover`,{background:c.danger,color:c.bg});
globalStyle(`${layout} button[aria-label] > svg.lucide${scope}`,{width:u.smallIcon,height:u.smallIcon});
const controls = ":is([data-appearance],button,input,textarea,select,label,small,dialog,nav,header,footer,[role=status],[role=tooltip])";
globalStyle(`${layout}[data-large] ${controls}${scope}`,{vars:{
  [v.font.size.sm]:accessible.type.sm,[v.font.size.md]:accessible.type.md,[v.font.size.lg]:accessible.type.lg,
  [u.icon]:accessible.type.md,[u.check]:accessible.type.lg,
}});
globalStyle(`${layout}[data-contrast] ${controls}${scope}`,{vars:{
  [c.text]:accessible.contrast.text,[c.textMuted]:accessible.contrast.muted,
  [u.line]:accessible.contrast.line,[u.focus]:accessible.contrast.focus,
}});
const still = {transitionDuration:"0s !important",animationDuration:"0s !important",animationIterationCount:"1 !important"} as const;
for(const suffix of ["","::before","::after"]){
  globalStyle(`${layout}[data-reduce] *${scope}${suffix}`,still);
  globalStyle(`${layout} *${scope}${suffix}`,{"@media":{"(prefers-reduced-motion: reduce)":still}});
}
export const tooltip = style({
  position:"fixed",inset:"auto",margin:0,pointerEvents:"none",maxWidth:`min(90vw, ${u.tipWidth})`,
  background:c.bg,color:c.text,border:line,boxShadow:u.shadow,borderRadius:u.radius,
  padding:`${p.tight} ${p.inset}`,fontSize:v.font.size.sm,overflowWrap:"anywhere",
});
