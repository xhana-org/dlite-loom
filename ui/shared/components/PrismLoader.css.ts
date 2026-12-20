import { keyframes, style } from "@vanilla-extract/css";
import { mix } from "../tokens/color";
import { neutral, vars } from "../tokens/theme.css";

const { font } = vars;

/** Monochrome three-body prism orbit.
 * Each prism uses a slightly different period (3.1s / 3.7s / 4.3s) so crossings drift organically. */
const orbitX = keyframes({
  "0%, 100%": { translate: "0.62em 0" },
  "50%": { translate: "-0.62em 0" },
});
const orbitY = keyframes({
  "0%, 100%": { translate: "0 0.24em" },
  "50%": { translate: "0 -0.24em" },
});
const prismDepth = keyframes({
  "0%, 100%": { scale: "0.68", opacity: 0.36 },
  "50%": { scale: "1.12", opacity: 1 },
});
const whip = "cubic-bezier(0.76, 0, 0.24, 1)";

export const stage = style({
  position: "relative",
  display: "inline-block",
  width: "2em",
  height: "1.3em",
  fontSize: font.size.sm,
  selectors: {
    "&[data-size=lg]": {
      fontSize: "26px",
    },
  },
});

export const track = style({
  position: "absolute",
  left: "50%",
  top: "50%",
  willChange: "translate",
  animation: `${orbitX} 3.1s ${whip} infinite`,
  selectors: {
    "&:nth-child(2)": { animationDuration: "3.7s", animationDelay: "-1.1s" },
    "&:nth-child(3)": { animationDuration: "4.3s", animationDelay: "-2.3s" },
  },
});

export const prism = style({
  display: "block",
  width: "0.62em",
  height: "0.82em",
  marginLeft: "-0.31em",
  marginTop: "-0.41em",
  clipPath: "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)",
  background: neutral.text,
  willChange: "translate, scale, opacity",
  animation: `${orbitY} 1.55s ${whip} -0.38s infinite, ${prismDepth} 1.55s ${whip} 0s infinite`,
  selectors: {
    [`${track}:nth-child(2) > &`]: {
      background: mix(neutral.text, 55, neutral.muted),
      animationDuration: "1.85s, 1.85s",
      animationDelay: "-1.56s, -1.1s",
    },
    [`${track}:nth-child(3) > &`]: {
      background: neutral.muted,
      animationDuration: "2.15s, 2.15s",
      animationDelay: "-2.84s, -2.3s",
    },
  },
});
