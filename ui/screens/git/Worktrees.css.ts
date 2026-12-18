import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, icon, radius, space, size, stroke } = vars;

export const list = style({
  display: "grid",
  gap: space[0.5],
  margin: 0,
  padding: 0,
  listStyle: "none",
});

/** One worktree: its branch over its folder, the remove button on the right. Same metrics as a sheet's choice line. */
export const row = style({
  display: "grid",
  gridTemplateColumns: "minmax(0,1fr) auto",
  alignItems: "center",
  columnGap: space[2],
  minHeight: size[10],
  padding: `${space[1.5]} ${space[1.5]} ${space[1.5]} ${space[3]}`,
  borderRadius: radius.xl,
  selectors: { "&:hover": { background: tint(color.text, 5) } },
});

export const name = style({
  gridColumn: 1,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const folder = style({
  gridColumn: 1,
  fontSize: font.size.xs,
  color: color.textMuted,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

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
