import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, radius, stroke, space, zIndex } = vars;

/** The terminal view's text, set on the output from terminal.fontSize and terminal.lineHeight; never a token. */
export const terminalFontVar = "--terminal-font-size";
export const terminalLineVar = "--terminal-line-height";

/** The space at the view's sides, which the input bar takes back. */
export const sessionGutter = `clamp(${space[3.5]}, 3vw, ${space[14]})`;

export const session = style({
  position: "relative",
  minWidth: 0,
  height: "100%",
  display: "flex",
  flexDirection: "column",
  padding: `0 ${sessionGutter}`,
});

export const output = style({
  position: "relative",
  flex: 1,
  minHeight: 0,
  overflow: "clip",
});

globalStyle(output + " [data-link]", {
  cursor: "pointer",
  textUnderlineOffset: "3px",
  textDecorationColor: color.accent,
});
globalStyle(output + " [data-link]:hover", {
  outline: stroke[1] + " solid " + color.accent,
  borderRadius: radius.xs,
});

// Shown while files are dragged over the terminal; never takes the pointer.
export const dropHint = style({
  position: "absolute",
  inset: 0,
  zIndex: zIndex.above,
  display: "grid",
  placeItems: "center",
  pointerEvents: "none",
  borderRadius: radius.xl,
  border: stroke[2] + " dashed " + color.accent,
  color: color.text,
  fontSize: font.size.sm,
  background: tint(color.bg, 72),
});
