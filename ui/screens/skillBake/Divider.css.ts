import { responsive } from "../../shared/tokens/responsive";
import { globalStyle, style } from "@vanilla-extract/css";
import { neutral, vars } from "../../shared/tokens/theme.css";
import { slide } from "./workspaceParts.css";

const { color, motion, zIndex, size, stroke } = vars;
export const divider = style({
  touchAction: "none",
  userSelect: "none",
  zIndex: zIndex.above,
  position: "relative",
  "@media": { [responsive.compact]: { display: "none" } },
});
globalStyle(`button.${divider}.${divider}`, {
  padding: 0,
  cursor: "col-resize",
  color: neutral.text,
  background: "transparent",
  border: "none",
  borderRadius: 0,
  width: size[3.5],
  marginLeft: `calc(${size[3.5]} / -2)`,
  alignItems: "center",
  justifyContent: "center",
});
globalStyle(divider + "::before", {
  content: '""',
  position: "absolute",
  insetBlock: 0,
  left: "50%",
  width: stroke[1],
  background: color.border,
  transition: `background ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(divider + ":hover::before", { background: neutral.muted });
globalStyle(`button.${divider}.${divider}[data-edge]:not([data-edge=''])`, {
  width: "100%",
  marginLeft: 0,
  display: "flex",
  background: color.border,
  cursor: "pointer",
  transition: `background ${motion.duration.fast} ${motion.ease.standard}`,
  "@media": { [responsive.compact]: { display: "none" } },
});
globalStyle(
  `button.${divider}.${divider}[data-edge]:not([data-edge='']):hover`,
  { background: neutral.muted, color: color.bg },
);
globalStyle(divider + "[data-edge]:not([data-edge=''])::before", {
  display: "none",
});
export const horizontalBar = style({
  position: "relative",
  zIndex: zIndex.above,
  userSelect: "none",
  touchAction: "none",
  flex: `0 0 ${size[3.5]}`,
  marginBlock: `calc(${size[3.5]} / -2)`,
  display: "grid",
  placeItems: "center",
  "::before": {
    content: '""',
    position: "absolute",
    insetInline: 0,
    height: stroke[1],
    top: "50%",
    background: color.border,
  },
});
globalStyle(`button.${horizontalBar}.${horizontalBar}[data-edge]`, {
  padding: 0,
  minHeight: 0,
  border: 0,
  borderRadius: 0,
  cursor: "row-resize",
  background: "transparent",
  transition:
    "flex-basis " + slide + ", margin " + slide + `, background ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(horizontalBar + ":hover::before", { background: neutral.muted });
globalStyle(`button.${horizontalBar}.${horizontalBar}[data-edge=bottom]`, {
  flexBasis: size[8],
  marginBlock: 0,
  background: color.border,
  color: neutral.text,
  cursor: "pointer",
});
globalStyle(horizontalBar + "[data-edge=bottom]::before", { display: "none" });
globalStyle(`button.${horizontalBar}.${horizontalBar}[data-edge=bottom]:hover`, {
  background: neutral.muted,
  color: color.bg,
});
