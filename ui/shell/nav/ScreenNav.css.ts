import { globalStyle, style } from "@vanilla-extract/css";
import { layout } from "../layout.css";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, icon, radius, size, space } = vars;

export const group = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  minWidth: 0,
});

export const tab = style({});
export const label = style({});

globalStyle(`${layout} ${group} button.${tab}`, {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1.5],
  borderRadius: radius.full,
  padding: `0 ${space[3]}`,
  minHeight: size[8],
  background: "transparent",
  borderColor: "transparent",
  color: color.textMuted,
});

globalStyle(`${layout} ${group} button.${tab}:hover:enabled`, {
  background: color.hover,
  color: color.text,
});

globalStyle(`${layout} ${group} button.${tab}[aria-pressed=true]`, {
  background: color.surface,
  color: color.text,
  fontWeight: font.weight.semibold,
});

globalStyle(`${layout} ${group} button.${tab} > svg.lucide`, {
  width: icon.md,
  height: icon.md,
  flexShrink: 0,
});

globalStyle(`${layout} ${group} button.${tab}[aria-label] > svg.lucide`, {
  width: icon.md,
  height: icon.md,
});

globalStyle(`${layout} ${group}[data-compact] button.${tab}`, {
  width: size[9],
  height: size[9],
  minHeight: size[9],
  aspectRatio: "1",
  padding: 0,
  gap: 0,
  borderRadius: radius.full,
  fontSize: font.size.sm,
});

globalStyle(`${layout} ${group}[data-compact] button.${tab} > svg.lucide`, {
  width: icon.lg,
  height: icon.lg,
});

globalStyle(`${layout} ${group}[data-compact] button.${tab}[aria-label] > svg.lucide`, {
  width: icon.lg,
  height: icon.lg,
});

globalStyle(`${layout} ${group}[data-compact] button.${tab}[aria-pressed=false] ${label}`, {
  display: "none",
});

globalStyle(`${layout} ${group}[data-compact] button.${tab}[aria-pressed=true]`, {
  width: "auto",
  aspectRatio: "auto",
  paddingInline: space[3],
  gap: space[1.5],
  background: color.selected,
  color: color.text,
  fontWeight: font.weight.semibold,
});
