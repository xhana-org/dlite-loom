import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { vars } from "../../shared/tokens/theme.css";

const { color, icon, radius, space, size, stroke } = vars;

export const list = style({
  display: "grid",
  gap: space[0.5],
  margin: 0,
  padding: 0,
  listStyle: "none",
});

/** A worktree's remove button, on the right of its sheet line. */
export const remove = style({});
globalStyle(`button.${remove}`, {
  gridColumn: 2,
  gridRow: "1 / span 2",
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  padding: 0,
  border: 0,
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  outline: "none",
});
globalStyle(`button.${remove}:enabled:hover`, { background: tint(color.danger, 12), color: color.danger });
globalStyle(`button.${remove}:focus-visible`, { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 40)}` });
globalStyle(`button.${remove}:disabled`, { opacity: 0.4, cursor: "default" });
globalStyle(`button.${remove} > svg.lucide`, { width: icon.md, height: icon.md });
