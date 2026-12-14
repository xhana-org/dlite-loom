import { responsive } from "../../../shared/tokens/responsive";
import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, space, stroke, size } = vars;

export const bar = style({
  display:"flex",alignItems:"center",padding:`${space[0.5]} 4%`,borderTop:stroke[1] + " solid "+color.border,
  background:color.surface,fontSize:font.size.xs,minHeight:size[6.5],
});
export const summary = style({display:"flex",alignItems:"center",gap:space[3],marginLeft:"auto",fontVariantNumeric:"tabular-nums"});
globalStyle(`button.${summary}`,{background:"transparent",border:"none",color:color.textMuted,padding:`${space[0.5]} ${space[1]}`});
globalStyle(summary+" b",{fontWeight:font.weight.semibold,color:color.text});
export const period = style({ "@media": { [responsive.compact]: { display: "none" } } });
export const level = { ok:style({}), warn:style({color:color.gold}), full:style({color:color.danger}) };
