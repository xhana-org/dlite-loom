import { motion } from "../../../shared/tokens/motion";
export { bar, grow } from "../workspaceParts.css";
export { paper } from "./paper.css";
import { responsive } from "../../../shared/tokens/responsive";
import { style, globalStyle } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";
import { layout } from "../workspaceParts.css";

const { color, space, font, radius } = vars;
export const issues = style({
  color: color.danger,
  padding: space.sm,
  maxHeight: "30%",
  overflow: "auto",
});
export const toggle = style({
  position:"relative",isolation:"isolate",display:"grid",gridTemplateColumns:"repeat(2,1fr)",
  padding:space.xs,borderRadius:radius.md,background:color.bg,border:"1px solid "+neutral.border,
  "::before":{
    content:'""',position:"absolute",zIndex:-1,insetBlock:space.xs,left:space.xs,
    width:"calc(50% - "+space.xs+")",borderRadius:radius.sm,background:neutral.raised,
    boxShadow:"inset 0 0 0 1px "+neutral.border,
    transition:"transform " + motion.slide,
  },
  selectors:{"&[data-preview=true]::before":{transform:"translateX(100%)"}},
});
globalStyle(toggle+" button[aria-pressed]",{
  background:"transparent",border:0,color:neutral.muted,padding:space.sm+" "+space.md,
  fontWeight:600,transition:"color " + motion.feedback,
});
globalStyle(toggle+"[data-preview] button[aria-pressed=true]",{color:neutral.text,background:"transparent"});
globalStyle(toggle+" button[aria-pressed]:hover",{color:neutral.text});
globalStyle(toggle+"::before",{"@media":{[responsive.reducedMotion]:{transition:"none"}}});
export const title = style({fontSize:"1.5em",fontWeight:700,lineHeight:1.5,minHeight:"1.5em"});
export const description = style({
  color:color.textMuted,lineHeight:1.6,minHeight:"1.6em",
  ":empty":{cursor:"text"},
  selectors:{"&:empty::before":{content:'"설명 추가"',color:color.textMuted}},
});
export const language = style({display:"block",color:neutral.muted,fontSize:font.size.sm});

export const prompt = style({
  display:"flex",alignItems:"flex-start",gap:space.sm,marginTop:space.sm,whiteSpace:"normal",
});
export const promptText = style({flex:1,minWidth:0,fieldSizing:"content",resize:"vertical"});
globalStyle(prompt+" textarea."+promptText,{
  lineHeight:1.55,maxHeight:"38vh",color:neutral.text,background:neutral.raised,
  borderColor:neutral.border,whiteSpace:"pre-wrap",
});
globalStyle(prompt+" textarea."+promptText+"[aria-invalid=true]",{borderColor:color.danger});
globalStyle(prompt+" button",{color:neutral.muted,padding:space.xs+" "+space.sm,userSelect:"none"});
export const grip = style({
  touchAction:"none",userSelect:"none",position:"absolute",left:-22,top:2,zIndex:1,
  width:22,height:28,
  "::before":{content:'"⠿"',fontSize:font.size.lg},
});
globalStyle("[data-sortable] > button."+grip,{
  background:"transparent",border:"none",padding:0,color:neutral.muted,cursor:"grab",
});
globalStyle("[data-sortable] > button."+grip+":hover",{color:neutral.text,background:neutral.raised});
globalStyle("[data-sortable][data-moving] > button."+grip,{cursor:"grabbing"});

export const promptDisplay = style({
  flex:1,minWidth:0,lineHeight:1.55,whiteSpace:"pre-wrap",overflowWrap:"anywhere",
  color:neutral.text,borderRadius:radius.sm,cursor:"text",userSelect:"text",
  ":hover":{background:neutral.raised},
});

export const chip = style({ display: "inline", boxDecorationBreak: "clone" });
export const binding = style({
  color: neutral.text,
  background: neutral.raised,
  borderRadius: radius.sm,
  boxDecorationBreak: "clone",
});
globalStyle(layout + " " + chip, {
  color: color.text,
  borderRadius: 24,
  background: color.bg,
  border: "1px solid " + color.border,
  padding: "2px 8px",
  fontSize: font.size.sm,
  maxWidth: "100%",
  width: "auto",
  fieldSizing: "content",
});

export const block = style({
  display: "block",
  padding: space.md,
  marginBlock: space.sm,
  border: "1px solid " + neutral.border,
  borderRadius: radius.md,
  background: neutral.surface,
  color: neutral.text,
  cursor: "text",
  userSelect: "text",
  "::before": {
    content: "attr(data-label)",
    display: "block",
    color: neutral.muted,
    fontSize: font.size.sm,
  },
});
globalStyle(block + "[hidden]", { display: "none" });

export const body = style({
  minHeight: "50%",
  outline: "none",
  paddingLeft: space.xs,
});
globalStyle(body + " > [data-sortable]", { position: "relative" });
globalStyle(body + "[data-dragging]", {
  userSelect: "none",
  cursor: "grabbing",
});
globalStyle(body + " > [data-moving]", { opacity: 0.42 });
globalStyle(body + " > [data-drop=before]", {
  boxShadow: "0 -2px 0 " + neutral.text,
});
globalStyle(body + " > [data-drop=after]", {
  boxShadow: "0 2px 0 " + neutral.text,
});
export const metadata = style({
  display: "grid",
  gap: space.xs,
  marginTop: 0,
  marginBottom: space.md,
});
globalStyle(layout + " " + body + ":focus-visible", { outline: "none" });

export const blockItem = style({
  display: "block",
  padding: space.sm,
  marginTop: space.xs,
  color: neutral.text,
  background: neutral.raised,
  borderRadius: radius.sm,
  whiteSpace: "pre-wrap",
  ":hover": { background: neutral.border },
});

export const paragraph = style({
  display: "block",
  minHeight: "1.5em",
  borderRadius: radius.sm,
  ":hover": { background: neutral.surface },
});
