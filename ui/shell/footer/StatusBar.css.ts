import { homeInset } from "../../shared/platform/visibleArea";
import { responsive } from "../../shared/tokens/responsive";
import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, space, size, icon, stroke } = vars;

export const bar = style({
  display:"flex",boxSizing:"content-box",paddingBottom:homeInset,
  background:color.surface,fontSize:font.size.xs,height:size[8],flexShrink:0,
  "@media": { [responsive.compact]: { height: size[6.5] } },
});
/** One end of the bar, and its share of what is free to drop on. */
export const side = style({ display:"flex",flex:"1 1 auto",minWidth:0,overflowX:"clip",padding:`0 ${space[2]}`,selectors:{ "&[data-end]":{ justifyContent:"flex-end" },"[data-carrying] &":{ overflowX:"visible" } } });
/** How wide a view is at first (px). */
export const WIDTH = 224;
/** With too little room the usage says less, and then the views give way. */
export const item = style({ display:"flex",alignItems:"center",minWidth:0,selectors:{ "&:has([data-tight])":{ flexShrink:0 },"[data-end] > &":{ flexDirection:"row-reverse" } } });
/** What it shows takes the bar's color for its own. */
export const view = style({ vars:{ [color.bg]:color.surface },display:"flex",flex:1,minWidth:0,height:"100%" });
/** Drags the width of the one it is beside, on its side away from the end of the bar. */
export const separator = style({ alignSelf:"stretch",flexShrink:0,width:size[2],cursor:"col-resize",touchAction:"none",outline:"none",background:`linear-gradient(${color.border},${color.border}) center / ${stroke[1]} 50% no-repeat` });
globalStyle(`${separator}:is(:hover, :focus-visible)`,{ backgroundSize:`${stroke[2]} 100%` });
export const summary = style({flex:1,minWidth:0,overflow:"hidden",display:"flex",alignItems:"center",gap:space[3],fontVariantNumeric:"tabular-nums"});
export const agent = style({flexShrink:0,display:"inline-flex",alignItems:"center",gap:space[1]});
export const providerIcon = style({width:icon.sm,height:icon.sm,color:color.text});
globalStyle(`${bar} button.${summary}`,{background:"transparent",border:"none",color:color.textMuted,padding:`${space[0.5]} ${space[1]}`});
globalStyle(`${bar} button.${summary}:enabled:hover`,{background:"transparent",color:color.text});
globalStyle(summary+" b",{fontWeight:font.weight.semibold,color:color.text});
/** Left out when the whole does not fit. */
export const long = style({ selectors: { "[data-tight] &": { display: "none" } } });
export const level = { ok:style({}), warn:style({color:color.warning}), full:style({color:color.danger}) };
