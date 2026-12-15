import { globalStyle, style } from "@vanilla-extract/css";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";
import { terminalFontVar, terminalLineVar } from "../Terminal.css";

const { color, font, stroke, motion, zIndex } = vars;
const terminalFont = `var(${terminalFontVar}, 14px)`;
const terminalLine = `var(${terminalLineVar}, 22px)`;
const slide = { transition: `transform ${motion.duration.slow} ${motion.ease.out}` };

export const surface = style({
  position: "absolute",
  inset: 0,
  overflow: "auto",
  userSelect: "text",
  scrollbarGutter: "stable",
  fontFamily: font.family.mono,
  fontSize: terminalFont,
  lineHeight: terminalLine,
  fontVariantLigatures: "none",
  cursor: "text",
  "@media": {
    [responsive.compact]: {
      touchAction: "pan-y pinch-zoom",
      selectors: { "&[data-original]": { touchAction: "auto" } },
    },
  },
  ...slide,
  selectors: {
    "&[aria-hidden=true]": {
      transform: "translateX(102%)",
      pointerEvents: "none",
    },
  },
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
