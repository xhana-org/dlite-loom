import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../tokens/theme.css";

const {color,space,control,radius,font} = vars;
export const field = style({width:"100%"});
export const trigger = style({
  display:"flex", alignItems:"center", justifyContent:"space-between",
  gap:space.sm, width:"100%", minWidth:0, textAlign:"left", overflowWrap:"anywhere",
});
globalStyle(trigger+" svg",{flexShrink:0});
export const sheet = style({
  position:"fixed", inset:"auto 0 0", margin:"0 auto", width:"min(100%,32rem)",
  maxWidth:"100%", maxHeight:"92dvh", boxSizing:"border-box", overflowY:"auto",
  background:color.surface, color:color.text, border:0,
  borderRadius:`${radius.panel} ${radius.panel} 0 0`,
  padding:`${space.sm} ${space.inset} max(${space.inset}, env(safe-area-inset-bottom))`,
  selectors:{"&::backdrop":{background:"rgb(0 0 0 / .42)"}},
});
export const actions = style({display:"flex",alignItems:"center",justifyContent:"space-between"});
globalStyle(`${sheet} ${actions} button[type=button]`,{
  background:"transparent",border:0,minHeight:control.touchTarget,color:color.textMuted,
});
globalStyle(`${sheet} ${actions} button[type=button]:last-child`,{color:color.accentCalm,fontWeight:650});
const height = control.touchTarget;
export const track = style({
  position:"relative",
  "::before":{content:'""',position:"absolute",insetInline:0,top:"50%",transform:"translateY(-50%)",
    height,background:control.hover,borderRadius:control.radius,pointerEvents:"none"},
});
export const wheel = style({
  position:"relative",height:`calc(5 * ${height})`,boxSizing:"border-box",
  paddingBlock:`calc(2 * ${height})`,overflowY:"auto",overscrollBehavior:"contain",
  scrollSnapType:"y mandatory",scrollbarWidth:"none",touchAction:"pan-y",
  maskImage:"linear-gradient(transparent, black 37%, black 63%, transparent)",
});
export const row = style({
  height,lineHeight:height,scrollSnapAlign:"center",textAlign:"center",cursor:"pointer",
  paddingInline:space.sm,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",
  fontSize:font.size.md,color:color.textMuted,userSelect:"none",
  selectors:{'&[aria-selected=true]':{color:color.text,fontWeight:650}},
});
export const preview = style({
  textAlign:"center",overflowWrap:"anywhere",color:color.textMuted,fontSize:font.size.sm,
});
