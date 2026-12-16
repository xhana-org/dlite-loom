import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../tokens/theme.css";

const { color, radius, font, space, size, container } = vars;
export const field = style({
  flexShrink:0,
  selectors:{"&[data-dropdown=field]":{width:"100%"}},
});
export const trigger = style({
  display:"inline-flex", alignItems:"center", justifyContent:"space-between",
  gap:space[1.5], maxWidth:"100%", minWidth:0, textAlign:"left", overflowWrap:"anywhere",
});
globalStyle(trigger+" svg",{flexShrink:0});
export const sheet = style({
  position:"fixed", inset:"auto 0 0", margin:"0 auto", width:`min(100%, ${container.lg})`,
  maxWidth:"100%", maxHeight:"92dvh", boxSizing:"border-box", overflowY:"auto",
  background:color.surface, color:color.text, border:0,
  borderRadius:`${radius["3xl"]} ${radius["3xl"]} 0 0`,
  padding:`${space[2]} ${space[2.5]} max(${space[2.5]}, env(safe-area-inset-bottom))`,
  selectors:{"&::backdrop":{background:"rgb(0 0 0 / .42)"}},
});
export const actions = style({display:"flex",alignItems:"center",justifyContent:"space-between"});
globalStyle(`${sheet} ${actions} button[type=button]`,{
  background:"transparent",border:0,minHeight:size[12],color:color.textMuted,
});
globalStyle(`${sheet} ${actions} button[type=button]:last-child`,{color:color.accent,fontWeight:font.weight.semibold});
const height = size[12];
export const track = style({
  position:"relative",
  "::before":{content:'""',position:"absolute",insetInline:0,top:"50%",transform:"translateY(-50%)",
    height,background:color.hover,borderRadius:radius.xl,pointerEvents:"none"},
});
export const wheel = style({
  position:"relative",height:`calc(5 * ${height})`,boxSizing:"border-box",
  paddingBlock:`calc(2 * ${height})`,overflowY:"auto",overscrollBehavior:"contain",
  scrollSnapType:"y mandatory",scrollbarWidth:"none",touchAction:"pan-y",
  maskImage:"linear-gradient(transparent, black 37%, black 63%, transparent)",
});
export const row = style({
  height,lineHeight:height,scrollSnapAlign:"center",textAlign:"center",cursor:"pointer",
  paddingInline:space[2],whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",
  fontSize:font.size.sm,color:color.textMuted,userSelect:"none",
  selectors:{'&[aria-selected=true]':{color:color.text,fontWeight:font.weight.semibold}},
});
export const preview = style({
  textAlign:"center",overflowWrap:"anywhere",color:color.textMuted,fontSize:font.size.xs,
});
