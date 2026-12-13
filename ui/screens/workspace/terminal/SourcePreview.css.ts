import { globalStyle, style } from "@vanilla-extract/css";
import { vars as v } from "../../../shared/tokens/theme.css";
const c=v.color;
export const dialog=style({
  background:c.surface,color:c.text,border:"1px solid "+c.border,borderRadius:v.radius.md,padding:0,
  width:"min(1000px,94vw)",height:"min(760px,86vh)",overflow:"hidden",
  selectors:{"&[open]":{display:"flex",flexDirection:"column"},"&::backdrop":{background:`rgb(from ${c.bg} r g b / 0.76)`}},
});
globalStyle(dialog+" :is(header,footer)",{display:"flex",alignItems:"center",padding:12,gap:12,fontSize:13});
globalStyle(dialog+" header span",{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",flex:1,direction:"rtl",textAlign:"left",color:c.textMuted});
globalStyle(dialog+" footer span:last-child",{marginLeft:"auto",color:c.mint});
export const code=style({
  flex:1,overflow:"auto",background:c.bg,fontFamily:v.font.family.mono,fontSize:14,lineHeight:"23px",
  whiteSpace:"pre",tabSize:4,userSelect:"text",paddingBlock:10,
});
globalStyle(code+" div",{minWidth:"100%",width:"max-content",paddingRight:18});
globalStyle(code+" div::before",{content:"attr(data-line)",display:"inline-block",width:"8ch",textAlign:"right",color:c.textMuted,userSelect:"none",marginRight:18});
globalStyle(code+" [data-current=yes]",{background:c.selected});
globalStyle(code+" mark",{background:c.mint,color:c.bg});

