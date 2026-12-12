import { globalStyle, style } from "@vanilla-extract/css";
import { vars as v } from "../../shared/tokens/theme.css";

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
  display:"grid",height:"100%",gridTemplateColumns:"minmax(0,1fr) minmax(0,1fr)",gap:1,background:c.border,
  [mobile]:{[narrow]:{height:"auto",gridTemplateColumns:"minmax(0,1fr)",gridTemplateRows:"70vh 60vh"}},
});
const panel = style({display:"flex",flexDirection:"column",minHeight:0,minWidth:0,background:c.bg});
export const board = style({position:"relative",overflow:"hidden",display:"flex",flexDirection:"column",minHeight:0,minWidth:0});
export const graph = style([panel,{flex:1}]);
export const editor = style([panel]);
export const side = style([panel,{
  position:"absolute",left:0,right:0,bottom:0,maxHeight:"55%",overflowY:"auto",
  background:c.surface,borderTop:border,boxShadow:`0 -8px 24px rgb(from ${c.bg} r g b / 0.5)`,
  transform:"translateY(100%)",visibility:"hidden",
  transition:"transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 200ms",
  selectors:{"&[data-open=true]":{transform:"translateY(0)",visibility:"visible",
    transition:"transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s"}},
}]);
export const paper = style({
  flex:1,minHeight:0,overflowY:"auto",padding:"18px 24px 50px",lineHeight:1.9,
  whiteSpace:"pre-wrap",overflowWrap:"anywhere",caretColor:c.mint,
});
export const chip = style({display:"inline",boxDecorationBreak:"clone"});
export const binding = style({color:c.accent,background:c.selected,borderRadius:5,boxDecorationBreak:"clone"});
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
  color:c.mint,borderRadius:24,background:c.bg,border:"1px solid "+c.border,
  padding:"2px 8px",fontSize:v.font.size.sm,maxWidth:"100%",width:"auto",fieldSizing:"content",
});
globalStyle(paper+" select",{color:c.mint,borderRadius:20,maxWidth:"100%",fieldSizing:"content",padding:"2px 6px"});
