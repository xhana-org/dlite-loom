import { globalStyle, style } from "@vanilla-extract/css";
import { responsive } from "../../shared/tokens/responsive";
import { tint } from "../../shared/tokens/color";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, radius, stroke, space, motion, zIndex } = vars;

/** The terminal view's text, set on the output from terminal.fontSize and terminal.lineHeight (Terminal.tsx); never a token. */
export const terminalFontVar = "--terminal-font-size";
export const terminalLineVar = "--terminal-line-height";
/** terminal.lineHeight as a ratio: aligned rows in the chat (tables, boxes) keep the terminal's proportions. */
export const terminalRatioVar = "--terminal-line-ratio";

const border = stroke[1] + " solid " + color.border;

export const session = style({
  position: "relative",
  minWidth: 0,
  height: "100%",
  display: "flex",
  flexDirection: "column",
  padding: `0 clamp(${space[3.5]}, 3vw, ${space[14]})`,
});

export const header = style({
  display: "flex",
  alignItems: "center",
  gap: space[3],
  flexWrap: "wrap",
  paddingBlock: space[3.5],
  "@media": {
    [responsive.compact]: {
      position: "absolute",
      insetInline: 0,
      top: 0,
      zIndex: zIndex.above,
      border: 0,
      pointerEvents: "none",
      padding: 0,
    },
  },
  color: color.textMuted,
  fontSize: font.size.xs,
});
globalStyle(header + " strong", { color: color.text, fontSize: font.size.sm });
globalStyle(header + " [data-live=yes]", { color: color.accent });
globalStyle(header + " > button", { pointerEvents: "auto" });

export const tabs = style({
  marginLeft: "auto",
  "@media": {
    [responsive.compact]: {
      position: "absolute",
      top: space[2],
      left: "50%",
      transform: "translateX(-50%)",
      width: "max-content",
      opacity: 0,
      visibility: "hidden",
      transition: "opacity 1s ease, visibility 0s 1s",
      selectors: {
        "&[data-visible=yes]": {
          visibility: "visible",
          opacity: 1,
          pointerEvents: "auto",
          transition: `opacity ${motion.duration.fast} ease`,
        },
      },
    },
  },
});

export const output = style({
  position: "relative",
  flex: 1,
  minHeight: 0,
  marginTop: space[3],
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

export const viewTools = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: space[2],
  paddingBlock: space[1],
});

export const viewButton = style({
  background: color.surface,
  border,
  borderRadius: radius.full,
  color: color.text,
  fontSize: font.size.xs,
  padding: `${space[2]} ${space[3]}`,
  cursor: "pointer",
});
