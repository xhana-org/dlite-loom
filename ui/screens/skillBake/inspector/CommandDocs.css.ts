import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, icon, motion, radius, size, space } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export { section } from "./sections.css";
export const row = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: space[1.5],
  paddingBlock: space[2],
});

export const danger = style({
  selectors: {
    "button&": {
      display: "grid",
      placeItems: "center",
      width: size[7],
      height: size[7],
      padding: 0,
      background: "transparent",
      border: "none",
      borderRadius: radius.sm,
      color: tint(color.danger, 68),
      transition: `background ${ease}, color ${ease}`,
    },
    "button&:enabled:hover": {
      background: tint(color.danger, 14),
      color: color.danger,
    },
  },
});
globalStyle(`button.${danger} > svg`, { width: icon.sm, height: icon.sm });
