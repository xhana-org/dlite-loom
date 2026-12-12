import { globalStyle, style } from "@vanilla-extract/css";
import { neutral, vars as v } from "../../shared/tokens/theme.css";

const c = v.color,
  p = v.space;
const mobile = "@media";
const narrow = "(max-width: 740px)";
const border = "1px solid " + c.border;
export const layout = style({
  height: "100%", display: "flex", flexDirection: "column",
});
export const scroll = style({overflow:"auto",flex:1});
export const nav = style({
  display:"flex",alignItems:"center",padding:"12px 4%",gap:p.sm,
  flexWrap:"wrap",borderBottom:border,background:c.surface,
});
globalStyle(nav+" strong",{fontSize:"18px",marginRight:"auto",color:c.mint});
export const home = style({maxWidth:980,margin:"0 auto",padding:"clamp(24px, 7vh, 80px) 5%"});
export const eyebrow = style({color:c.mint,fontSize:"12px",letterSpacing:"0.15em",fontWeight:700});
globalStyle(home+" h1",{fontSize:"clamp(26px,4vw,38px)",margin:"12px 0"});
export const sub = style({color:c.textMuted,lineHeight:1.7});
export const columns = style({
  display:"grid",gridTemplateColumns:"minmax(220px, 32%) minmax(0,1fr)",gap:p.lg,marginTop:32,
  [mobile]:{[narrow]:{gridTemplateColumns:"minmax(0,1fr)"}},
});
export const rail = style({
  display:"flex",flexDirection:"column",gap:6,minWidth:0,
  [mobile]:{[narrow]:{flexDirection:"row",overflowX:"auto",paddingBottom:8}},
});
export const number = style({color:c.textMuted,fontFamily:v.font.family.mono,fontSize:"12px",marginRight:10});
export const detail = style({
  background:c.surface,border,borderRadius:16,padding:"clamp(20px,4vw,42px)",lineHeight:1.65,
});
globalStyle(detail+" h2",{fontSize:"26px",margin:"22px 0 8px"});
globalStyle(detail+" p",{color:c.textMuted,marginBottom:32});
export const file = style({display:"block",width:"100%",marginTop:8});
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
globalStyle(`${layout} :is(button,input,select,textarea)`, {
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
globalStyle(`${layout} :focus-visible`, {
  outline: `2px solid ${c.accent}`,
  outlineOffset: -2,
});
globalStyle(`${layout} *`, {
  scrollbarColor: `${c.border} transparent`,
  scrollbarWidth: "thin",
});

globalStyle(layout+" :is("+rail+" button,button"+file+")",{
  minHeight:46,padding:"12px 16px",textAlign:"left",borderRadius:9,fontSize:v.font.size.md,
  overflow:"hidden",textOverflow:"ellipsis",flexShrink:0,
});
globalStyle(layout+" "+chip,{
  color:c.text,borderRadius:24,background:c.bg,border:"1px solid "+c.border,
  padding:"2px 8px",fontSize:v.font.size.sm,maxWidth:"100%",width:"auto",fieldSizing:"content",
});
globalStyle(paper+" select",{color:c.text,borderRadius:20,maxWidth:"100%",fieldSizing:"content",padding:"2px 6px"});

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
