import { globalStyle, style } from "@vanilla-extract/css";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";
import { layout } from "../layout.css";

const { color, radius, space, size, stroke } = vars;

export const bar = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  height: "36px",
  flexShrink: 0,
  paddingInline: space[2],
  background: color.bg,
  borderBottom: `${stroke[1]} solid transparent`,
  // The system buttons sit in window coordinates, independent of the text-size setting.
  selectors: {
    "&[data-native-controls]": { height: "40px" },
  },
});

export const titleSlot = style({
  display: "flex",
  alignItems: "center",
  flex: 1,
  minWidth: 0,
  height: "100%",
  overflow: "hidden",
  "@media": {
    [responsive.compact]: {
      selectors: {
        [`${bar}[data-native-controls] &`]: { paddingLeft: "80px" },
      },
    },
  },
});

globalStyle(`${bar}:has(${titleSlot}:not(:empty))`, {
  borderBottomColor: color.border,
});

globalStyle(`${layout} ${bar} > button`, {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: size[8],
  height: size[8],
  padding: 0,
  borderRadius: radius.full,
  background: "transparent",
  borderColor: "transparent",
  color: color.textMuted,
});

globalStyle(`${layout} ${bar} > button:hover:enabled`, {
  background: color.hover,
  color: color.text,
});

globalStyle(`${layout} ${bar} > button[data-close]:enabled:hover`, {
  background: color.danger,
  color: color.bg,
});
