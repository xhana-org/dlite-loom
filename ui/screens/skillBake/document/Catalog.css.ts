export { bar, grow, muted } from "../workspaceParts.css";
export { paper } from "./paper.css";
import { style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { font } = vars;
export const catalog = style({
  selectors: {
    "textarea&": {
      fontFamily: font.family.mono, tabSize: 4, resize: "none",
      border: "none", borderRadius: 0, lineHeight: 1.7, whiteSpace: "pre",
    },
  },
});
