import { style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, shadow, space, size, zIndex } = vars;

/** The canvas's top right corner: the save light, and under it what went wrong. */
export const corner = style({
  position: "absolute",
  top: space[3],
  right: space[3],
  zIndex: zIndex.above,
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-end",
  gap: space[2],
  maxWidth: `calc(100% - 2 * ${space[3]})`,
  pointerEvents: "none",
});
export const light = style({
  width: size[2],
  height: size[2],
  borderRadius: radius.full,
  pointerEvents: "auto",
  background: color.connected,
  boxShadow: `0 0 0 3px rgb(from ${color.connected} r g b / 0.18)`,
  selectors: {
    "&[data-state=saving]": { background: color.gold, boxShadow: `0 0 0 3px rgb(from ${color.gold} r g b / 0.18)` },
    "&[data-state=failed]": { background: color.disconnected, boxShadow: `0 0 0 3px rgb(from ${color.disconnected} r g b / 0.18)` },
  },
});
export const error = style({
  pointerEvents: "auto",
  padding: `${space[1.5]} ${space[2]}`,
  borderRadius: radius.md,
  background: color.surface,
  boxShadow: shadow.float,
  color: color.danger,
  fontSize: font.size.xs,
});
