import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, stroke, space } = vars;
const border = stroke[1] + " solid " + color.border;

export const fitBox = style({
  display: "block",
  minWidth: 0,
  maxWidth: "100%",
  selectors: { "&[data-fit]": { overflow: "clip" } },
});

export const sheet = style({
  display: "block",
  position: "relative",
  width: "max-content",
  transformOrigin: "top left",
  selectors: { "&[data-terminal]": { minWidth: "var(--terminal-width)" } },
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

export const fullGrid = style({
  background: color.bg,
  color: color.text,
  border,
  borderRadius: radius.xl,
  width: "96dvw",
  maxWidth: "96dvw",
  maxHeight: "92dvh",
  padding: space[3],
  selectors: { "&::backdrop": { background: "rgb(from " + color.bg + " r g b / .76)" } },
});

globalStyle(fullGrid + " pre", {
  whiteSpace: "pre",
  fontFamily: font.family.mono,
  fontSize: font.size.base,
  maxHeight: "75dvh",
  overflow: "auto",
  userSelect: "text",
  lineHeight: 1.5,
});
