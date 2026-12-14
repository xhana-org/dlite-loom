import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../tokens/theme.css";

const { color, space, control, font, radius } = vars;
export const snack = style({
  position:"absolute",bottom:space.lg,left:"50%",transform:"translateX(-50%)",zIndex:5,
  display:"flex",alignItems:"center",gap:space.sm,padding:`${space.tight} ${space.sm} ${space.tight} ${space.md}`,
  width:"max-content",maxWidth:`min(90%, ${control.composer})`,maxHeight:"50%",overflow:"auto",
  background:color.raised,color:color.text,border:`${control.stroke} solid ${control.line}`,boxShadow:control.shadow,
  borderRadius:radius.panel,fontSize:font.size.sm,overflowWrap:"anywhere",
});
globalStyle(`${snack} button[aria-label]`,{padding:space.tight,display:"grid",placeItems:"center",flexShrink:0});
