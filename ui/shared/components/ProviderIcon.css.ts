import { globalStyle, style } from "@vanilla-extract/css";

export const icon = style({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flex: "none",
  width: "1em",
  height: "1em",
  lineHeight: 1,
});

globalStyle(`${icon} svg`, {
  width: "100%",
  height: "100%",
  display: "block",
});
