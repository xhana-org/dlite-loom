import { style } from "@vanilla-extract/css";
import { vars } from "../tokens/theme.css";

const { color } = vars;

/** Overlay aligned over an input/textarea cell to paint inline ghost completions. */
export const ghost = style({
  gridArea: "1 / 1",
  zIndex: 1,
  minWidth: 0,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  overflow: "hidden",
  pointerEvents: "none",
  userSelect: "none",
});

export const typed = style({
  visibility: "hidden",
});

export const suffix = style({
  color: color.textMuted,
  opacity: 0.65,
  pointerEvents: "auto",
  cursor: "pointer",
  selectors: {
    "&:hover": {
      color: color.text,
      opacity: 0.85,
    },
  },
});

export const hint = style({
  color: color.textMuted,
  opacity: 0.45,
});
