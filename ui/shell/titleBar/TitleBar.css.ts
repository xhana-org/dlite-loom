import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";
import { layout } from "../layout.css";

const { color, font, motion, radius, space, size, stroke } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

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
  transition: `padding-left ${motion.duration.base} ${motion.ease.out}`,
  selectors: {
    [`[data-sidebar=collapsed] ${bar}[data-native-controls] &`]: { paddingLeft: "80px" },
  },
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

export const versionText = style({
  flexShrink: 0,
  paddingInline: space[1.5],
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  color: color.textMuted,
  opacity: 0.72,
  userSelect: "none",
});

export const versionBtn = style({});
globalStyle(`${layout} ${bar} > button.${versionBtn}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  flexShrink: 0,
  width: "auto",
  height: size[6.5],
  padding: `0 ${space[2]}`,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`${layout} ${bar} > button.${versionBtn}:hover:enabled`, {
  background: tint(color.text, 6),
  color: color.text,
});
globalStyle(`${layout} ${bar} > button.${versionBtn}[data-update=ready]`, {
  background: tint(color.accent, 14),
  color: color.accent,
});
globalStyle(`${layout} ${bar} > button.${versionBtn}[data-update=ready]:hover:enabled`, {
  background: tint(color.accent, 22),
});
globalStyle(`${layout} ${bar} > button.${versionBtn}[data-error=true]`, {
  color: color.danger,
});

/** The bug report button after the version: an icon and its words, no border and no background. */
export const reportBtn = style({});
globalStyle(`${layout} ${bar} > button.${reportBtn}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  flexShrink: 0,
  width: "auto",
  height: size[6.5],
  padding: `0 ${space[1.5]}`,
  border: "none",
  background: "transparent",
  color: color.textMuted,
  fontSize: font.size.xs,
  whiteSpace: "nowrap",
  opacity: 0.72,
  transition: `color ${ease}, opacity ${ease}`,
});
globalStyle(`${layout} ${bar} > button.${reportBtn}:hover`, { color: color.text, opacity: 1 });
globalStyle(`${layout} ${bar} > button.${reportBtn} > svg.lucide`, { width: "14px", height: "14px" });

export const oldVersion = style({
  color: color.textMuted,
  textDecoration: "line-through",
  opacity: 0.75,
});

export const arrow = style({
  color: color.textMuted,
  opacity: 0.7,
});

export const newVersion = style({
  color: color.accent,
  fontWeight: font.weight.semibold,
});

export const winBtn = style({});
globalStyle(`${layout} ${bar} > button.${winBtn}`, {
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

globalStyle(`${layout} ${bar} > button.${winBtn}:hover:enabled`, {
  background: color.hover,
  color: color.text,
});

globalStyle(`${layout} ${bar} > button.${winBtn}[data-close]:enabled:hover`, {
  background: color.danger,
  color: color.bg,
});
