import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { container, responsive } from "../../../shared/tokens/responsive";
import { syntaxKindColors } from "../../../shared/tokens/syntax";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, space } = vars;

export const scroller = style({
  flex: 1,
  minHeight: 0,
  overflowX: "hidden",
  overflowY: "auto",
  overscrollBehavior: "contain",
  background: color.bg,
  paddingBottom: "var(--dock-height, 0px)",
});

/** The painted text and the textarea share one cell, so the cell is as tall as the text and neither scrolls. */
export const stack = style({ position: "relative", display: "grid", minHeight: "100%", contain: "layout style" });

const fade = keyframes({ from: { opacity: 1 }, to: { opacity: 0 } });

/** A line lit for a moment where a jump opened. */
export const flash = style({
  position: "absolute",
  left: 0,
  right: 0,
  pointerEvents: "none",
  background: tint(color.accent, 22),
  animation: `${fade} 1.4s ease-out forwards`,
});

/** Everything that decides where text wraps; both layers take it whole, so they wrap alike. */
const sameText = {
  gridArea: "1 / 1",
  margin: 0,
  border: 0,
  boxSizing: "border-box",
  padding: `${space[2.5]} ${space[4]}`,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  lineHeight: 1.65,
  tabSize: 4,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  wordBreak: "break-word",
  "@media": { [responsive.compact]: { fontSize: font.size.xs } },
  "@container": { [container.narrow]: { fontSize: font.size.xs } },
} as const;

export const painted = style({ ...sameText, color: color.text, pointerEvents: "none" });

for (const [kind, tone] of Object.entries(syntaxKindColors)) {
  globalStyle(`${painted} [data-syntax="${kind}"]`, { color: tone });
}

/** Typed into, not seen: its glyphs are clear, the painted text below shows through. */
export const input = style({
  ...sameText,
  // The cell stretches it to the painted text's size; a percentage height would not resolve and leave it two rows tall.
  alignSelf: "stretch",
  justifySelf: "stretch",
  minWidth: 0,
  minHeight: 0,
  resize: "none",
  overflow: "hidden",
  outline: "none",
  background: "transparent",
  color: "transparent",
  caretColor: color.text,
});

/** Ctrl or Cmd held over the text: a click looks the name up. */
globalStyle(`${stack}[data-jump] ${input}`, { cursor: "pointer" });
