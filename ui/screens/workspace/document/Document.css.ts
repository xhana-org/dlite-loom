export { bar, grow } from "../workspaceParts.css";
export { paper } from "./paper.css";
import { responsive } from "../../../shared/tokens/responsive";
import { style, globalStyle } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";
import { layout } from "../workspaceParts.css";

const { color, font, radius, space, motion, stroke, zIndex, size } = vars;
export const issues = style({
  color: color.danger,
  padding: space[2],
  maxHeight: "30%",
  overflow: "auto",
});
export const toggle = style({
  position:"relative",isolation:"isolate",display:"grid",gridTemplateColumns:"repeat(2,1fr)",
  padding:space[1],borderRadius:radius.lg,background:color.bg,border:stroke[1] + " solid "+color.border,
  "::before":{
    content:'""',position:"absolute",zIndex:zIndex.under,insetBlock:space[1],left:space[1],
    width:"calc(50% - "+space[1]+")",borderRadius:radius.sm,background:color.raised,
    boxShadow:"inset 0 0 0 " + stroke[1] + " "+color.border,
    transition:`transform ${motion.duration.base} ${motion.ease.out}`,
  },
  selectors:{"&[data-preview=true]::before":{transform:"translateX(100%)"}},
});
globalStyle(toggle+" button[aria-pressed]",{
  background:"transparent",border:0,color:neutral.muted,padding:space[2]+" "+space[3],
  fontWeight:font.weight.semibold,transition:`color ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(toggle+"[data-preview] button[aria-pressed=true]",{color:neutral.text,background:"transparent"});
globalStyle(toggle+" button[aria-pressed]:hover",{color:neutral.text});
globalStyle(toggle+"::before",{"@media":{[responsive.reducedMotion]:{transition:"none"}}});
export const title = style({fontSize:"1.5em",fontWeight:font.weight.bold,lineHeight:1.5,minHeight:"1.5em"});
export const description = style({
  color:color.textMuted,lineHeight:1.6,minHeight:"1.6em",
  ":empty":{cursor:"text"},
  selectors:{"&:empty::before":{content:'"설명 추가"',color:color.textMuted}},
});
export const language = style({display:"block",color:neutral.muted,fontSize:font.size.xs});

export const prompt = style({
  display:"flex",alignItems:"flex-start",gap:space[2],marginTop:space[2],whiteSpace:"normal",
});
export const promptText = style({flex:1,minWidth:0,fieldSizing:"content",resize:"vertical"});
globalStyle(prompt+" textarea."+promptText,{
  lineHeight:1.55,maxHeight:"38vh",color:neutral.text,background:color.raised,
  borderColor:color.border,whiteSpace:"pre-wrap",
});
globalStyle(prompt+" textarea."+promptText+"[aria-invalid=true]",{borderColor:color.danger});
globalStyle(prompt+" button",{color:neutral.muted,padding:space[1]+" "+space[2],userSelect:"none"});
export const grip = style({
  touchAction:"none",userSelect:"none",position:"absolute",left:`calc(-1 * ${space[6]})`,top:space[0.5],zIndex:zIndex.raised,
  width:size[5.5],height:size[7],
  "::before":{content:'"⠿"',fontSize:font.size.base},
});
globalStyle("[data-sortable] > button."+grip,{
  background:"transparent",border:"none",padding:0,color:neutral.muted,cursor:"grab",
});
globalStyle("[data-sortable] > button."+grip+":hover",{color:neutral.text,background:color.raised});
globalStyle("[data-sortable][data-moving] > button."+grip,{cursor:"grabbing"});

export const promptDisplay = style({
  flex:1,minWidth:0,lineHeight:1.55,whiteSpace:"pre-wrap",overflowWrap:"anywhere",
  color:neutral.text,borderRadius:radius.sm,cursor:"text",userSelect:"text",
  ":hover":{background:color.raised},
});

export const chip = style({ display: "inline", boxDecorationBreak: "clone" });
export const binding = style({
  color: neutral.text,
  background: color.raised,
  borderRadius: radius.sm,
  boxDecorationBreak: "clone",
});
globalStyle(layout + " " + chip, {
  color: color.text,
  borderRadius: radius["3xl"],
  background: color.bg,
  border: stroke[1] + " solid " + color.border,
  padding: `${space[0.5]} ${space[2]}`,
  fontSize: font.size.xs,
  maxWidth: "100%",
  width: "auto",
  fieldSizing: "content",
});

export const block = style({
  display: "block",
  padding: space[3],
  marginBlock: space[2],
  border: stroke[1] + " solid " + color.border,
  borderRadius: radius.lg,
  background: color.surface,
  color: neutral.text,
  cursor: "text",
  userSelect: "text",
  "::before": {
    content: "attr(data-label)",
    display: "block",
    color: neutral.muted,
    fontSize: font.size.xs,
  },
});
globalStyle(block + "[hidden]", { display: "none" });

export const body = style({
  minHeight: "50%",
  outline: "none",
  paddingLeft: space[1],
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
  gap: space[1],
  marginTop: 0,
  marginBottom: space[3],
});
globalStyle(layout + " " + body + ":focus-visible", { outline: "none" });

export const blockItem = style({
  display: "block",
  padding: space[2],
  marginTop: space[1],
  color: neutral.text,
  background: color.raised,
  borderRadius: radius.sm,
  whiteSpace: "pre-wrap",
  ":hover": { background: color.border },
});

export const paragraph = style({
  display: "block",
  minHeight: "1.5em",
  borderRadius: radius.sm,
  ":hover": { background: color.surface },
});
