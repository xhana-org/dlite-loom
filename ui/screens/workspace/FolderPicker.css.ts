import { style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";

const { color, space, stroke } = vars;
export const dialog = style({
  width:"min(92vw, 32rem)", maxHeight:"90dvh", margin:"auto", padding:space[3],
  background:color.surface, color:color.text, border:stroke[1]+" solid "+color.border,
  selectors: { "&::backdrop": { background:"rgb(0 0 0 / 50%)" } },
});
export const row = style({display:"flex", gap:space[2], flexWrap:"wrap", alignItems:"center", minHeight:"44px"});
export const path = style({overflowWrap:"anywhere", paddingBlock:space[2]});
export const list = style({height:"48dvh", overflow:"auto", overscrollBehavior:"contain"});
export const folder = style({
  display:"block", width:"100%", minHeight:"44px", textAlign:"left", overflowWrap:"anywhere",
  borderBottom:stroke[1]+" solid "+color.border,
});
