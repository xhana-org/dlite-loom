import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";
import { responsive } from "../../shared/tokens/responsive";
import { layout } from "./workspaceParts.css";

const { color, font, radius, space, size, stroke } = vars;
const border = stroke[1] + " solid " + color.border;
export const nav = style({
  display: "flex",
  alignItems: "center",
  padding: `${space[2]} ${space[5]}`,
  gap: space[1],
  flexWrap: "wrap",
  "@media": { [responsive.compact]: { padding: `${space[3]} ${space[2.5]}`, gap: space[1] } },
  borderBottom: border,
  background: color.surface,
});
globalStyle(nav + " strong", {
  display: "inline-flex",
  alignItems: "center",
  gap: space[2],
  fontSize: font.size.base,
  letterSpacing: "-0.035em",
  marginRight: space[5],
  "@media": { [responsive.compact]: { display: "none" } },
  color: color.text,
});
globalStyle(nav + " strong img", {
  width: size[8],
  height: size[8],
  pointerEvents: "none",
});
globalStyle(`${layout} ${nav} button`, {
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
globalStyle(`${layout} ${nav} button:hover:enabled`, {
  background: color.hover,
  color: color.text,
});
globalStyle(`${layout} ${nav} button[aria-pressed=true]`, {
  background: color.surface,
  color: color.text,
  fontWeight: font.weight.semibold,
});
export const connection = style({
  fontSize: font.size.xs, whiteSpace: "nowrap", color: color.textMuted,
  selectors: { "&[data-live=yes]": { color: color.accent } },
});
export const lastTab = style({ marginInlineEnd: "auto" });
globalStyle(`${layout} ${nav} button[aria-label]`, {
  width: size[8],
  padding: 0,
  "@media": { [responsive.compact]: {
    width: size[10], height: size[10], flexShrink: 0, borderRadius: "50%",
  } },
});
globalStyle(`${layout} ${nav} button[data-close]:enabled:hover`, {
  background: color.danger,
  color: color.bg,
});
export const menu = style({
  "@media": { [responsive.compact]: { marginInlineEnd: `calc(${space[1.5]} - ${space[1]})` } },
});
globalStyle(`${layout} ${nav} button.${menu}`, {
  "@media": { [responsive.mediumUp]: { display: "none" } },
});
globalStyle(`${layout} ${nav} button[aria-pressed]`, {
  "@media": { [responsive.compact]: {
    fontSize: font.size.sm,
    padding: `${space[1]} ${space[2.5]}`,
    gap: space[1],
  } },
});
