import { globalStyle, style } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { font, space } = vars;
export const property = style({
  display:"grid",flex:1,minWidth:0,alignItems:"center",gap:space[2],
  gridTemplateColumns:"minmax(0, 2fr) minmax(0, 3fr)",
});
export const propertyName = style({
  display:"flex",alignItems:"center",flexWrap:"wrap",gap:space[1],minWidth:0,fontSize:font.size.xs,overflowWrap:"anywhere",
});
globalStyle(propertyName+" small",{color:neutral.muted,overflowWrap:"anywhere"});
globalStyle(propertyName+" small",{flexBasis:"100%"});
export const propertyValue = style({display:"grid",minWidth:0,gap:space[1]});
globalStyle(propertyValue+" :is(input,select)",{width:"100%",minWidth:0});
