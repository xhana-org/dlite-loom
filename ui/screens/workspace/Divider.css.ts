import { motion } from "../../shared/tokens/motion";
import { responsive } from "../../shared/tokens/responsive";
import { globalStyle, style } from "@vanilla-extract/css";
import { neutral, vars } from "../../shared/tokens/theme.css";
import { layout, slide } from "./workspaceParts.css";

const { color } = vars;
export const divider = style({
  touchAction: "none",
  userSelect: "none",
  zIndex: 2,
  position: "relative",
  "@media": { [responsive.compact]: { display: "none" } },
});
globalStyle(layout + " button." + divider, {
  padding: 0,
  cursor: "col-resize",
  color: neutral.text,
  background: "transparent",
  border: "none",
  borderRadius: 0,
  width: 14,
  marginLeft: -7,
  alignItems: "center",
  justifyContent: "center",
});
globalStyle(divider + "::before", {
  content: '""',
  position: "absolute",
  insetBlock: 0,
  left: "50%",
  width: 1,
  background: neutral.border,
  transition: "background " + motion.feedback,
});
globalStyle(divider + ":hover::before", { background: neutral.muted });
globalStyle(layout + " button." + divider + "[data-edge]:not([data-edge=''])", {
  width: "100%",
  marginLeft: 0,
  display: "flex",
  background: neutral.border,
  cursor: "pointer",
  transition: "background " + motion.feedback,
  "@media": { [responsive.compact]: { display: "none" } },
});
globalStyle(
  layout + " button." + divider + "[data-edge]:not([data-edge='']):hover",
  { background: neutral.muted, color: color.bg },
);
globalStyle(divider + "[data-edge]:not([data-edge=''])::before", {
  display: "none",
});
export const horizontalBar = style({
  position: "relative",
  zIndex: 2,
  userSelect: "none",
  touchAction: "none",
  flex: "0 0 14px",
  marginBlock: -7,
  display: "grid",
  placeItems: "center",
  "::before": {
    content: '""',
    position: "absolute",
    insetInline: 0,
    height: 1,
    top: "50%",
    background: neutral.border,
  },
});
globalStyle(layout + " " + horizontalBar + "[data-edge]", {
  padding: 0,
  minHeight: 0,
  border: 0,
  borderRadius: 0,
  cursor: "row-resize",
  background: "transparent",
  transition:
    "flex-basis " + slide + ", margin " + slide + ", background " + motion.feedback,
});
globalStyle(horizontalBar + ":hover::before", { background: neutral.muted });
globalStyle(layout + " " + horizontalBar + "[data-edge=bottom]", {
  flexBasis: 32,
  marginBlock: 0,
  background: neutral.border,
  color: neutral.text,
  cursor: "pointer",
});
globalStyle(horizontalBar + "[data-edge=bottom]::before", { display: "none" });
globalStyle(layout + " " + horizontalBar + "[data-edge=bottom]:hover", {
  background: neutral.muted,
  color: color.bg,
});
