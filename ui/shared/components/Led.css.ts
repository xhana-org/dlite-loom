import { keyframes, style } from "@vanilla-extract/css";
import { responsive } from "../tokens/responsive";
import { vars } from "../tokens/theme.css";

const { color, motion, radius, size } = vars;

const pulse = keyframes({
  "0%, 100%": { opacity: 1 },
  "50%": { opacity: 0.35 },
});

export const led = style({
  display: "block",
  flexShrink: 0,
  width: size[1.5],
  height: size[1.5],
  borderRadius: radius.full,
  background: color.danger,
  selectors: {
    "&[data-state=on]": {
      background: color.success,
      animation: `${pulse} ${motion.duration.loop} ${motion.ease.inOut} infinite`,
    },
    "&[data-state=wait]": {
      background: color.warning,
      animation: `${pulse} ${motion.duration.loop} ${motion.ease.inOut} infinite`,
    },
    "&[data-state=none]": { background: color.textMuted, opacity: 0.5 },
  },
  "@media": {
    [responsive.reducedMotion]: { animation: "none" },
  },
});
