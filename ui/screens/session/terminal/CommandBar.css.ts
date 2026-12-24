import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";
import { sessionGutter } from "../Session.css";

const { color, font, icon, radius, size, space, stroke } = vars;

/** Edge to edge under the terminal; its lists open over the terminal, so they never move it. */
export const bar = style({
  position: "relative",
  flexShrink: 0,
  marginInline: `calc(-1 * ${sessionGutter})`,
  padding: space[2],
  borderTop: `${stroke[1]} solid ${color.border}`,
  background: color.surface,
});

export const form = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  margin: 0,
});

export const toggle = style({});
globalStyle(`button.${toggle}${toggle}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[10],
  height: size[10],
  padding: 0,
  border: "none",
  borderRadius: radius.lg,
  background: "transparent",
  color: color.textMuted,
  touchAction: "manipulation",
});
globalStyle(`button.${toggle}${toggle}:enabled:hover`, { background: tint(color.text, 8), color: color.text });
globalStyle(`button.${toggle}${toggle}[aria-expanded=true]`, { background: tint(color.text, 8), color: color.accent });
globalStyle(`button.${toggle}${toggle}:disabled`, { opacity: 0.4 });
globalStyle(`button.${toggle}${toggle}[aria-label] > svg.lucide`, { width: icon.xl, height: icon.xl });

export const field = style({});
globalStyle(`input.${field}${field}`, {
  flex: 1,
  minWidth: 0,
  height: size[10],
  padding: `0 ${space[3]}`,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.lg,
  outline: "none",
  background: color.bg,
  color: color.text,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
});
globalStyle(`input.${field}${field}:focus`, { borderColor: color.accent });
globalStyle(`input.${field}${field}::placeholder`, { color: color.textMuted });
globalStyle(`input.${field}${field}:disabled`, { opacity: 0.5 });
