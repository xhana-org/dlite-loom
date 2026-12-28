import { style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { vars } from "../tokens/theme.css";

const { color, radius, size, space } = vars;

export const led = style({
  display: "block",
  flexShrink: 0,
  width: size[2],
  height: size[2],
  borderRadius: radius.full,
  color: color.danger,
  background: "currentColor",
  boxShadow: `0 0 0 ${space[0.5]} ${tint("currentColor", 16)}`,
  selectors: {
    "&[data-state=on]": { color: color.success },
    "&[data-state=wait]": { color: color.warning },
    "&[data-state=none]": { color: color.textMuted, opacity: 0.5 },
  },
});
