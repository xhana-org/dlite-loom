import { globalStyle, style } from "@vanilla-extract/css";
import { vars as v } from "../../shared/tokens/theme.css";

export const quota = style({display:"flex",alignItems:"center",gap:v.space.xs,fontSize:v.font.size.sm});
globalStyle(quota+" button",{fontSize:v.font.size.sm,color:v.color.textMuted,fontVariantNumeric:"tabular-nums"});
globalStyle(quota+" b",{fontWeight:600,color:v.color.text});
export const warn = style({color:v.color.gold});
export const full = style({color:v.color.danger});
