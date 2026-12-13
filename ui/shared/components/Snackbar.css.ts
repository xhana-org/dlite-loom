import { globalStyle, style } from "@vanilla-extract/css";
import { vars as v } from "../tokens/theme.css";
const {color:c,space:p,control:u} = v;
export const snack = style({
  position:"absolute",bottom:p.lg,left:"50%",transform:"translateX(-50%)",zIndex:5,
  display:"flex",alignItems:"center",gap:p.sm,padding:`${p.tight} ${p.sm} ${p.tight} ${p.md}`,
  width:"max-content",maxWidth:`min(90%, ${u.composer})`,maxHeight:"50%",overflow:"auto",
  background:c.raised,color:c.text,border:`${u.stroke} solid ${u.line}`,boxShadow:u.shadow,
  borderRadius:v.radius.panel,fontSize:v.font.size.sm,overflowWrap:"anywhere",
});
globalStyle(`${snack} button[aria-label]`,{padding:p.tight,display:"grid",placeItems:"center",flexShrink:0});
