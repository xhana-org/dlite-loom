import { style, globalStyle } from "@vanilla-extract/css";
import { neutral, vars as v } from "../../../shared/tokens/theme.css";
import { bar } from "../Workspace.css";
const p = v.space;
export const section = style({
  display: "grid",
  gridTemplateColumns: "minmax(0,1fr)",
  gap: p.md,
  padding: p.md,
  borderBottom: `1px solid ${v.color.border}`,
});
export const row = style({ display: "flex", alignItems: "center", gap: p.xs });
export const item = style({
  display: "grid",
  gap: p.xs,
  gridTemplateColumns: "minmax(0,1fr)",
  fontSize: v.font.size.sm,background:neutral.raised,padding:p.sm,borderRadius:v.radius.md,
});
globalStyle(`${section} label`, {
  display: "grid",
  gap: p.xs,
  color: neutral.muted,
  fontSize: v.font.size.sm,
});
globalStyle(`${section} button`, {
  overflow: "hidden",
  textOverflow: "ellipsis",
});
globalStyle(`${row} button`, { padding: `${p.xs} ${p.sm}` });
export const script = style({
  minHeight: "7em",
  resize: "vertical",
  selectors: { "textarea&": { fontFamily: v.font.family.mono } },
});
export const danger = style({
  selectors: { "button&:enabled": { color: v.color.danger } },
});

export const action = style({
  display:"grid",gridTemplateColumns:"minmax(0,1fr)",gap:p.sm,padding:p.sm,
  borderLeft:"2px solid "+neutral.border, background:v.color.bg,
});

export const check = style({
  selectors: { [`${section} &`]: { display: "flex", alignItems: "center", gap: p.sm, color: "inherit", whiteSpace: "nowrap" } },
});

// Model rows: label on the left, an always-editable underlined note on the right.
export const model = style({
  display: "grid", gridTemplateColumns: "minmax(0,auto) minmax(0,1fr)", alignItems: "center",
  gap: p.sm, fontSize: v.font.size.sm,
  selectors: { "&[data-checked=false]": { color: v.color.textMuted } },
});
export const note = style({
  selectors: {
    [`${section} input&`]: {
      background: "transparent", border: "none", borderBottom: `1px solid rgb(from ${v.color.border} r g b / 0.6)`,
      borderRadius: 0, padding: `2px 0`, color: v.color.text, width: "100%",
    },
    [`${section} ${model}[data-checked=false] input&`]: { color: v.color.textMuted },
    [`${section} input&:focus`]: { borderBottomColor: v.color.accent, outline: "none" },
    [`${section} input&::placeholder`]: { color: v.color.textMuted, opacity: 0.7 },
  },
});

// Reads as plain text until clicked; the focused field shows an underline.
export const title = style({
  selectors: {
    [`${bar} input&`]: {
      background: "transparent", border: "none", borderBottom: "1px solid transparent", borderRadius: 0,
      padding: "2px 0", fontWeight: 600, cursor: "text",
      fieldSizing:"content",width:"auto",minWidth:"2ch",maxWidth:"36ch",flex:"0 1 auto",
    },
    [`${bar} input&:hover`]: { borderBottomColor: `rgb(from ${v.color.border} r g b / 0.6)` },
    [`${bar} input&:focus`]: { borderBottomColor: v.color.accent, outline: "none" },
  },
});
export const nodeHeading = style({display:"flex",alignItems:"center",gap:p.xs,minWidth:0,maxWidth:"100%"});
export const formatPicker = style({
  position:"relative",display:"inline-flex",flexShrink:0,alignItems:"center",
  "::after":{
    content:'""',position:"absolute",right:7,width:5,height:5,marginTop:-3,
    borderRight:"1px solid currentColor",borderBottom:"1px solid currentColor",
    transform:"rotate(45deg)",pointerEvents:"none",opacity:0,transition:"opacity 120ms ease",
  },
  selectors:{"&:is(:hover,:focus-within)::after":{opacity:1}},
});
export const fileFormat = style({
  selectors:{
    [bar+" "+formatPicker+" select&"]:{
      appearance:"none",fieldSizing:"content",color:neutral.text,background:"transparent",
      border:"1px solid transparent",padding:"2px 18px 2px 2px",cursor:"pointer",
      fontSize:"inherit",fontWeight:600,colorScheme:"dark",outline:"none",
      transition:"background 120ms ease, border-color 120ms ease",
    },
    [bar+" "+formatPicker+" select&:is(:hover,:focus-visible)"]:{
      background:neutral.raised,borderColor:neutral.border,
    },
  },
});
globalStyle(section+" select",{
  backgroundColor:neutral.raised,color:neutral.text,border:"1px solid "+neutral.border,
  borderRadius:v.radius.sm,padding:p.sm,cursor:"pointer",fontSize:v.font.size.sm,colorScheme:"dark",
});
globalStyle(section+" select:hover",{borderColor:neutral.muted});
globalStyle(section+" select:focus-visible",{outline:"1px solid "+neutral.text});

export const property = style({
  display:"grid",flex:1,minWidth:0,alignItems:"center",gap:p.sm,
  gridTemplateColumns:"minmax(0, 2fr) minmax(0, 3fr)",
});
export const propertyName = style({
  display:"flex",alignItems:"center",flexWrap:"wrap",gap:p.xs,minWidth:0,fontSize:v.font.size.sm,overflowWrap:"anywhere",
});
globalStyle(propertyName+" small",{color:neutral.muted,overflowWrap:"anywhere"});
globalStyle(propertyName+" small",{flexBasis:"100%"});
export const propertyValue = style({display:"grid",minWidth:0,gap:p.xs});
globalStyle(propertyValue+" :is(input,select)",{width:"100%",minWidth:0});
export const edgeFields = style({
  display:"grid",gap:p.sm,padding:p.sm,borderRadius:v.radius.md,background:neutral.raised,
});

export const directory = style({
  color:neutral.text,background:neutral.surface,borderRadius:v.radius.sm,padding:p.sm,
  overflowWrap:"anywhere",fontSize:v.font.size.sm,userSelect:"text",
});

export const heading = style({position:"sticky",top:0,zIndex:1});
export const collapse = style({
  selectors:{
    [bar+" button&"]:{
      width:32,height:32,padding:0,fontSize:v.font.size.lg,lineHeight:1,
      color:neutral.text,background:neutral.raised,borderColor:neutral.border,
    },
  },
});
