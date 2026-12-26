import { globalStyle, style } from "@vanilla-extract/css";
import { responsive } from "../../shared/tokens/responsive";
import { tint } from "../../shared/tokens/color";
import { vars } from "../../shared/tokens/theme.css";

const { color, container, font, size, space } = vars;

export const heading = style({
  display: "flex",
  alignItems: "center",
  flexShrink: 0,
  width: `min(100%, ${container["4xl"]})`,
  marginInline: "auto",
  paddingBlock: space[2],
  color: color.textMuted,
  fontSize: font.size.sm,
  selectors: {
    "&[data-in-titlebar]": {
      width: "auto",
      maxWidth: "100%",
      minWidth: 0,
      minHeight: 0,
      marginInline: 0,
      paddingBlock: 0,
      paddingInline: `${space[3]} ${space[2]}`,
      justifyContent: "flex-start",
      fontSize: font.size.xs,
    },
  },
  "@media": {
    [responsive.compact]: {
      fontSize: font.size.xs,
      gap: space[2],
      justifyContent: "center",
      minHeight: `calc(${size[12]} + 2 * ${space[2.5]})`,
      paddingInline: size[12],
    },
  },
});

export const led = style({
  display: "none",
  flexShrink: 0,
  width: size[2],
  height: size[2],
  borderRadius: vars.radius.full,
  color: color.danger,
  background: "currentColor",
  boxShadow: `0 0 0 ${space[0.5]} ${tint("currentColor", 16)}`,
  selectors: { "&[data-online=yes]": { color: color.success } },
  "@media": { [responsive.compact]: { display: "block" } },
});

export const viewport = style({
  minWidth: 0,
  overflowX: "auto",
  overflowY: "hidden",
  scrollbarWidth: "none",
  overscrollBehaviorX: "contain",
  whiteSpace: "nowrap",
  textOverflow: "ellipsis",
  selectors: {
    "&[data-gesture]": { cursor: "grab", userSelect: "none", touchAction: "pan-y pinch-zoom" },
    "&[data-gesture]:active": { cursor: "grabbing" },
    "&[data-scrolled]": { textOverflow: "clip" },
  },
});

globalStyle(`${viewport} strong + span`, { marginInlineStart: space[2] });
globalStyle(`${viewport} strong`, {
  color: color.text,
  fontSize: font.size.base,
  "@media": { [responsive.compact]: { fontSize: font.size.sm } },
});
globalStyle(`${heading}[data-in-titlebar] ${viewport} strong`, {
  fontSize: font.size.sm,
});
