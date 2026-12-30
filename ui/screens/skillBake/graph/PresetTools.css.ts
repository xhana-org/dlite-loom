import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, shadow, space, size, stroke, zIndex } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

/** Below the overlay toolbar's top-right buttons: the save light, and under it what went wrong. */
export const corner = style({
  position: "absolute",
  top: `calc(${size[12]} + ${space[3]})`,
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
  background: color.success,
  boxShadow: `0 0 0 3px rgb(from ${color.success} r g b / 0.18)`,
  selectors: {
    "&[data-state=saving]": { background: color.warning, boxShadow: `0 0 0 3px rgb(from ${color.warning} r g b / 0.18)` },
    "&[data-state=failed]": { background: color.danger, boxShadow: `0 0 0 3px rgb(from ${color.danger} r g b / 0.18)` },
  },
});
export const error = style({
  pointerEvents: "auto",
  display: "inline-flex",
  alignItems: "center",
  gap: space[2],
  maxWidth: "100%",
  padding: `${space[1.5]} ${space[2]} ${space[1.5]} ${space[3]}`,
  borderRadius: radius.md,
  background: color.surface,
  border: `${stroke[1]} solid ${tint(color.danger, 32)}`,
  boxShadow: shadow.float,
  color: color.text,
  fontSize: font.size.xs,
  lineHeight: 1.4,
});
export const errorText = style({
  color: color.danger,
  minWidth: 0,
});
export const errorAction = style({
  selectors: {
    "button&&": {
      flexShrink: 0,
      padding: `${space[1]} ${space[2]}`,
      border: "none",
      borderRadius: radius.sm,
      background: tint(color.danger, 14),
      color: color.danger,
      fontSize: font.size.xs,
      fontWeight: font.weight.semibold,
      transition: `background ${ease}`,
    },
    "button&&:hover:enabled": {
      background: tint(color.danger, 22),
    },
  },
});
export const errorClose = style({
  selectors: {
    "button&&": {
      flexShrink: 0,
      display: "grid",
      placeItems: "center",
      width: size[6.5],
      height: size[6.5],
      padding: 0,
      border: "none",
      borderRadius: radius.sm,
      background: "transparent",
      color: color.textMuted,
      transition: `background ${ease}, color ${ease}`,
    },
    "button&&:hover:enabled": {
      background: tint(color.text, 8),
      color: color.text,
    },
  },
});
globalStyle(`button.${errorClose} > svg`, { width: icon.sm, height: icon.sm });
