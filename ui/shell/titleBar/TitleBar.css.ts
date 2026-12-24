import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";
import { layout } from "../layout.css";

const { color, font, radius, space, size } = vars;

export const nav = style({
  display: "flex",
  alignItems: "center",
  padding: `${space[2]} ${space[5]}`,
  gap: space[1],
  flexWrap: "wrap",
  background: color.surface,
  // The system buttons sit in window coordinates, independent of the text-size setting.
  selectors: {
    "&[data-native-controls]": { paddingLeft: "88px", minHeight: "48px", flexShrink: 0 },
  },
});

export const navSlot = style({
  display: "inline-flex",
  alignItems: "center",
  marginInlineEnd: "auto",
});

globalStyle(nav + " strong", {
  display: "inline-flex",
  alignItems: "center",
  gap: space[2],
  fontSize: font.size.base,
  letterSpacing: "-0.035em",
  marginRight: space[5],
  color: color.text,
});

globalStyle(nav + " strong img", {
  width: size[8],
  height: size[8],
  pointerEvents: "none",
});

globalStyle(`${layout} ${nav} > button`, {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1.5],
  borderRadius: radius.full,
  paddingInline: space[3],
  minHeight: size[8],
  background: "transparent",
  borderColor: "transparent",
  color: color.textMuted,
});

globalStyle(`${layout} ${nav} > button:hover:enabled`, {
  background: color.hover,
  color: color.text,
});

globalStyle(`${layout} ${nav} > button[aria-label]`, {
  width: size[8],
  padding: 0,
});

globalStyle(`${layout} ${nav} > button[data-close]:enabled:hover`, {
  background: color.danger,
  color: color.bg,
});
