import { globalStyle } from "@vanilla-extract/css";
import { vars } from "../shared/tokens/theme.css";

globalStyle("*, *::before, *::after", { boxSizing: "border-box" });

globalStyle("html, body, #root", {
  margin: 0,
  height: "100%",
});

// The page does not bounce past its edges (pull-to-refresh, rubber banding).
globalStyle("html, body", { overscrollBehavior: "none" });

globalStyle("body", {
  background: vars.color.bg,
  color: vars.color.text,
  fontFamily: vars.font.family.ui,
  fontSize: vars.font.size.md,
});
