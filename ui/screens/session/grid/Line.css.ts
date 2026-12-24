import { style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { font } = vars;

export const run = style({
  color: "var(--run-fg)",
  backgroundColor: "var(--run-bg)",
  fontWeight: font.weight.normal,
  fontStyle: "normal",
  selectors: {
    "&[data-fixed]": { display: "inline-block", width: "var(--run-width)" },
    "&[data-bold]": { fontWeight: font.weight.bold },
    "&[data-italic]": { fontStyle: "italic" },
    "&[data-dim]": { opacity: 0.65 },
    '&[data-decoration="underline"]': { textDecorationLine: "underline" },
    '&[data-decoration="strike"]': { textDecorationLine: "line-through" },
  },
});

/** Hangul is drawn narrower than its two cells; a little larger, it fills them and stands close together. */
const wideScale = 1.14;
export const wide = style({
  display: "inline-block",
  fontSize: `${wideScale}em`,
  width: `calc(2ch / ${wideScale})`,
  textAlign: "center",
  overflow: "visible",
});

export const narrow = style({
  display: "inline-block",
  width: "1ch",
  textAlign: "center",
  overflow: "visible",
});
