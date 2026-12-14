import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../tokens/theme.css";

const { color, font, radius, layout, stroke, shadow, space, zIndex } = vars;
export const snack = style({
  position:"absolute",bottom:space[5],left:"50%",transform:"translateX(-50%)",zIndex:zIndex.toast,
  display:"flex",alignItems:"center",gap:space[2],padding:`${space[1.5]} ${space[2]} ${space[1.5]} ${space[3]}`,
  width:"max-content",maxWidth:`min(90%, ${layout.composer})`,maxHeight:"50%",overflow:"auto",
  background:color.raised,color:color.text,border:`${stroke[1]} solid ${color.line}`,boxShadow:shadow.float,
  borderRadius:radius["3xl"],fontSize:font.size.xs,overflowWrap:"anywhere",
});
globalStyle(`${snack} button[aria-label]`,{padding:space[1.5],display:"grid",placeItems:"center",flexShrink:0});
