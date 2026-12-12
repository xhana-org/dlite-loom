import { style, globalStyle } from "@vanilla-extract/css";
import { neutral, vars as v } from "../../../shared/tokens/theme.css";
export const frame = style({ position: "relative", flex: 1, minHeight: 0 });
export const issues = style({
  color: v.color.danger,
  padding: v.space.sm,
  maxHeight: "30%",
  overflow: "auto",
});
export const code = style({});
export const input = style({});
globalStyle(`${frame} :is(pre,textarea)`, {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  margin: 0,
  padding: v.space.lg,
  fontFamily: v.font.family.mono,
  fontSize: v.font.size.md,
  lineHeight: 1.65,
  whiteSpace: "pre",
  tabSize: 4,
  overflow: "auto",
  scrollbarGutter: "stable",
  border: 0,
  fontVariantLigatures: "none",
});
globalStyle(`${frame} textarea`, {
  resize: "none",
  color: "transparent",
  caretColor: v.color.text,
  background: "transparent",
});
globalStyle(`${frame} pre[aria-hidden=true]`, { pointerEvents: "none" });
globalStyle(`${code} [data-color="#79B8FF" i]`, { color: v.color.accent });
globalStyle(`${code} [data-color="#9ECBFF" i]`, { color: v.color.mint });
globalStyle(`${code} [data-color="#F97583" i]`, { color: v.color.danger });
globalStyle(`${code} [data-color="#B392F0" i]`, { color: v.color.violet });
globalStyle(`${code} [data-color="#6A737D" i]`, { color: v.color.textMuted });

export const catalog = style({
  selectors: {
    "textarea&": {
      fontFamily: v.font.family.mono, tabSize: 4, resize: "none",
      border: "none", borderRadius: 0, lineHeight: 1.7, whiteSpace: "pre",
    },
  },
});

const c = v.color;
export const toggle = style({
  position:"relative",isolation:"isolate",display:"grid",gridTemplateColumns:"repeat(2,1fr)",
  padding:v.space.xs,borderRadius:v.radius.md,background:c.bg,border:"1px solid "+neutral.border,
  "::before":{
    content:'""',position:"absolute",zIndex:-1,insetBlock:v.space.xs,left:v.space.xs,
    width:"calc(50% - "+v.space.xs+")",borderRadius:v.radius.sm,background:neutral.raised,
    boxShadow:"inset 0 0 0 1px "+neutral.border,
    transition:"transform 200ms cubic-bezier(.2,.8,.2,1)",
  },
  selectors:{"&[data-preview=true]::before":{transform:"translateX(100%)"}},
});
globalStyle(toggle+" button[aria-pressed]",{
  background:"transparent",border:0,color:neutral.muted,padding:v.space.sm+" "+v.space.md,
  fontWeight:600,transition:"color 140ms ease",
});
globalStyle(toggle+"[data-preview] button[aria-pressed=true]",{color:neutral.text,background:"transparent"});
globalStyle(toggle+" button[aria-pressed]:hover",{color:neutral.text});
globalStyle(toggle+"::before",{"@media":{"(prefers-reduced-motion: reduce)":{transition:"none"}}});
export const title = style({fontSize:"1.5em",fontWeight:700,lineHeight:1.5,minHeight:"1.5em"});
export const description = style({
  color:c.textMuted,lineHeight:1.6,minHeight:"1.6em",
  ":empty":{cursor:"text"},
  selectors:{"&:empty::before":{content:'"설명 추가"',color:c.textMuted}},
});
export const language = style({display:"block",color:neutral.muted,fontSize:v.font.size.sm});

export const prompt = style({
  display:"flex",alignItems:"flex-start",gap:v.space.sm,marginTop:v.space.sm,whiteSpace:"normal",
});
export const promptText = style({flex:1,minWidth:0,fieldSizing:"content",resize:"vertical"});
globalStyle(prompt+" textarea."+promptText,{
  lineHeight:1.55,maxHeight:"38vh",color:neutral.text,background:neutral.raised,
  borderColor:neutral.border,whiteSpace:"pre-wrap",
});
globalStyle(prompt+" textarea."+promptText+"[aria-invalid=true]",{borderColor:c.danger});
globalStyle(prompt+" button",{color:neutral.muted,padding:v.space.xs+" "+v.space.sm,userSelect:"none"});
export const grip = style({
  touchAction:"none",userSelect:"none",position:"absolute",left:-22,top:2,zIndex:1,
  width:22,height:28,
  "::before":{content:'"⠿"',fontSize:v.font.size.lg},
});
globalStyle("[data-sortable] > button."+grip,{
  background:"transparent",border:"none",padding:0,color:neutral.muted,cursor:"grab",
});
globalStyle("[data-sortable] > button."+grip+":hover",{color:neutral.text,background:neutral.raised});
globalStyle("[data-sortable][data-moving] > button."+grip,{cursor:"grabbing"});

export const promptDisplay = style({
  flex:1,minWidth:0,lineHeight:1.55,whiteSpace:"pre-wrap",overflowWrap:"anywhere",
  color:neutral.text,borderRadius:v.radius.sm,cursor:"text",userSelect:"text",
  ":hover":{background:neutral.raised},
});
