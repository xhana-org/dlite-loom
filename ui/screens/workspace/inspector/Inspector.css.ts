export { bar, grow, muted } from "../workspaceParts.css";
import { style } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";
import { bar } from "../workspaceParts.css";

const { color, space, control, font } = vars;
export { section, row, item } from "./sections.css";
export const danger = style({
  selectors: { "button&:enabled": { color: color.danger } },
});

// Reads as plain text until clicked; the focused field shows an underline.
export const title = style({
  selectors: {
    [`${bar} input&`]: {
      background: "transparent", border: "none", borderBottom: "1px solid transparent", borderRadius: 0,
      padding: "2px 0", fontWeight: 600, cursor: "text",
      fieldSizing:"content",width:"auto",minWidth:"2ch",maxWidth:"36ch",flex:"0 1 auto",
    },
    [`${bar} input&:hover`]: { borderBottomColor: `rgb(from ${color.border} r g b / 0.6)` },
    [`${bar} input&:focus`]: { borderBottomColor: color.accent, outline: "none" },
  },
});
export const nodeHeading = style({display:"flex",alignItems:"center",gap:space.xs,minWidth:0,maxWidth:"100%"});
export const formatPicker = style({display:"inline-flex",flexShrink:0,alignItems:"center"});

export const heading = style({position:"sticky",top:0,zIndex:1});
export const collapse = style({
  selectors:{
    [bar+" button&"]:{
      width:control.target,height:control.target,padding:0,fontSize:font.size.lg,lineHeight:1,
      color:neutral.text,background:neutral.raised,borderColor:neutral.border,
    },
  },
});
