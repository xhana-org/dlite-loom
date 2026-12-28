import { fontFace, globalStyle, style } from "@vanilla-extract/css";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";
import symbolsFont from "./SymbolsNerdFontMono-Regular.woff2";
import { terminalFontVar, terminalLineVar } from "../Session.css";

const { color, font, stroke, zIndex } = vars;
const terminalFont = `var(${terminalFontVar}, 14px)`;
const terminalLine = `var(${terminalLineVar}, 22px)`;

// Symbols Nerd Font Mono v3.4.0. Only shell icons use this face, leaving cell metrics to the text font.
const symbols = fontFace({
  src: `url(${symbolsFont}) format("woff2")`,
  unicodeRange: "U+E000-F8FF, U+F0000-FFFFD",
  fontDisplay: "swap",
});

export const surface = style({
  position: "absolute",
  inset: 0,
  overflowX: "hidden",
  overflowY: "auto",
  userSelect: "text",
  scrollbarGutter: "stable",
  fontFamily: `${symbols}, ${font.family.mono}`,
  fontSize: terminalFont,
  lineHeight: terminalLine,
  fontVariantLigatures: "none",
  cursor: "text",
  "@media": {
    [responsive.compact]: {
      touchAction: "pan-y pinch-zoom",
    },
  },
});

export const sheet = style({
  position: "relative",
  overflowX: "clip",
});

export const row = style({
  display: "block",
  whiteSpace: "pre",
  height: terminalLine,
  lineHeight: terminalLine,
});

export const measure = style({
  position: "absolute",
  top: 0,
  left: 0,
  visibility: "hidden",
  width: "1ch",
  height: terminalLine,
});

const cursorPosition = {
  top: `calc(var(--cursor-row, 0) * ${terminalLine})`,
  left: "calc(var(--cursor-column, 0) * 1ch)",
};

export const cursor = style({
  ...cursorPosition,
  position: "absolute",
  height: `calc(${terminalLine} - 1px)`,
  width: "1ch",
  background: color.accent,
  opacity: 0.65,
  pointerEvents: "none",
});

export const preedit = style({
  ...cursorPosition,
  position: "absolute",
  height: terminalLine,
  lineHeight: terminalLine,
  whiteSpace: "pre",
  zIndex: zIndex.raised,
  pointerEvents: "none",
  color: color.text,
  background: color.bg,
  textDecoration: "underline",
  textUnderlineOffset: "4px",
});

export const keyboard = style({});
globalStyle(surface + " textarea." + keyboard, {
  position: "absolute",
  ...cursorPosition,
  width: stroke[1],
  height: stroke[1],
  padding: 0,
  border: 0,
  opacity: 0,
  resize: "none",
});
