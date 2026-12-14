import { globalStyle, style } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { space, font } = vars;
export const property = style({
  display:"grid",flex:1,minWidth:0,alignItems:"center",gap:space.sm,
  gridTemplateColumns:"minmax(0, 2fr) minmax(0, 3fr)",
});
export const propertyName = style({
  display:"flex",alignItems:"center",flexWrap:"wrap",gap:space.xs,minWidth:0,fontSize:font.size.sm,overflowWrap:"anywhere",
});
globalStyle(propertyName+" small",{color:neutral.muted,overflowWrap:"anywhere"});
globalStyle(propertyName+" small",{flexBasis:"100%"});
export const propertyValue = style({display:"grid",minWidth:0,gap:space.xs});
globalStyle(propertyValue+" :is(input,select)",{width:"100%",minWidth:0});
