import { globalStyle, style } from "@vanilla-extract/css";
import { responsive } from "../../shared/tokens/responsive";
import { tint } from "../../shared/tokens/color";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, motion, radius, size, stroke, space, zIndex } = vars;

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

export const zoomButton = style({});
globalStyle(`${output} button.${zoomButton}`, {
  position: "absolute",
  top: space[2],
  right: space[2],
  zIndex: zIndex.above,
  width: size[8],
  height: size[8],
  padding: 0,
  display: "grid",
  placeItems: "center",
  borderRadius: radius.full,
  border: `${stroke[1]} solid ${tint(color.line, 60)}`,
  background: tint(color.surface, 62),
  color: color.text,
  opacity: 0.72,
  backdropFilter: "blur(6px)",
  transition: `opacity ${motion.duration.fast} ${motion.ease.standard}, background ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`${output} button.${zoomButton}:is(:hover, :active, :focus-visible)`, {
  opacity: 1,
  background: tint(color.raised, 85),
});

export const keyBar = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  marginInline: `calc(-1 * clamp(${space[3.5]}, 3vw, ${space[14]}))`,
  padding: `${space[1]} ${space[2]}`,
  borderTop: border,
  background: color.surface,
  overflowX: "auto",
  scrollbarWidth: "none",
  touchAction: "pan-x",
  selectors: { "&::-webkit-scrollbar": { display: "none" } },
});

export const keyButton = style({});
globalStyle(`${keyBar} button.${keyButton}`, {
  flex: "0 0 auto",
  minWidth: size[8],
  height: size[8],
  padding: `0 ${space[2]}`,
  borderRadius: radius.md,
  border,
  background: color.raised,
  color: color.text,
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  lineHeight: 1,
  userSelect: "none",
  touchAction: "manipulation",
});
globalStyle(`${keyBar} button.${keyButton}:active`, {
  background: color.active,
});
globalStyle(`${keyBar} button.${keyButton}[aria-pressed=true]`, {
  borderColor: color.accent,
});
