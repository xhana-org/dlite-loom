import { style } from "@vanilla-extract/css";

export const layout = style({
  height: "100%",
  display: "flex",
  flexDirection: "column",
  paddingTop: "env(safe-area-inset-top)",
});
