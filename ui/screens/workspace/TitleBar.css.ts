import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";
import { responsive } from "../../shared/tokens/responsive";
import { layout } from "./workspaceParts.css";

const { color, space, control, font, radius } = vars;
const border = "1px solid " + color.border;
export const nav = style({
  display: "flex",
  alignItems: "center",
  padding: `${space.sm} ${space.lg}`,
  gap: space.xs,
  flexWrap: "wrap",
  "@media": { [responsive.compact]: { paddingInline: space.xs, gap: 0 } },
  borderBottom: border,
  background: color.surface,
});
globalStyle(nav + " strong", {
  display: "inline-flex",
  alignItems: "center",
  gap: space.sm,
  fontSize: font.size.lg,
  letterSpacing: "-0.035em",
  marginRight: space.lg,
  "@media": { [responsive.compact]: { display: "none" } },
  color: color.text,
});
globalStyle(nav + " strong img", {
  width: control.target,
  height: control.target,
  pointerEvents: "none",
});
globalStyle(`${layout} ${nav} button`, {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: space.tight,
  borderRadius: radius.pill,
  paddingInline: space.md,
  minHeight: control.target,
  background: "transparent",
  borderColor: "transparent",
  color: color.textMuted,
});
globalStyle(`${layout} ${nav} button:hover:enabled`, {
  background: control.hover,
  color: color.text,
});
globalStyle(`${layout} ${nav} button[aria-pressed=true]`, {
  background: color.surface,
  color: color.text,
  fontWeight: 650,
});
export const lastTab = style({ marginInlineEnd: "auto" });
globalStyle(`${layout} ${nav} button[aria-label]`, {
  width: control.target,
  padding: 0,
});
globalStyle(`${layout} ${nav} button[data-close]:enabled:hover`, {
  background: color.danger,
  color: color.bg,
});
export const menu = style({});
globalStyle(`${layout} ${nav} button.${menu}`, {
  "@media": { [responsive.mediumUp]: { display: "none" } },
});
globalStyle(`${layout} ${nav} button:not([aria-label])`, {
  "@media": { [responsive.compact]: { paddingInline: space.tight } },
});
