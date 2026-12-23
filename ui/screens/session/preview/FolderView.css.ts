import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { container, responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, size, space } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const cardBg = tint(color.raised, 35);

export const frame = style({
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[1.5],
  "@media": {
    [responsive.compact]: {
      paddingTop: space[2],
    },
  },
  "@container": {
    [container.narrow]: {
      paddingTop: space[2],
    },
  },
});

/** Align FolderEntries scroll container's horizontal padding with the header card (`space[2]`). */
globalStyle(`${frame} > :last-child`, {
  padding: `0 ${space[2]} ${space[3]}`,
});

export const bar = style({
  display: "flex",
  alignItems: "center",
  gap: space[1.5],
  flexShrink: 0,
  marginInline: space[2],
  padding: `${space[1]} ${space[1.5]} ${space[1]} ${space[2]}`,
  borderRadius: radius.xl,
  background: cardBg,
});

export const crumbs = style({
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  flex: 1,
  minWidth: 0,
  overflowX: "auto",
  scrollbarWidth: "none",
});

export const sep = style({
  width: icon.sm,
  height: icon.sm,
  flexShrink: 0,
  color: color.textMuted,
  opacity: 0.6,
});

export const crumb = style({});
globalStyle(`button.${crumb}${crumb}`, {
  flexShrink: 0,
  height: size[7],
  padding: `0 ${space[2]}`,
  border: "none",
  borderRadius: radius.md,
  background: "transparent",
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${crumb}${crumb}:hover:enabled`, {
  background: tint(color.text, 8),
  color: color.text,
});
globalStyle(`button.${crumb}${crumb}[data-current=yes]`, {
  color: color.text,
  fontWeight: font.weight.semibold,
  cursor: "default",
});

export const up = style({});
globalStyle(`button.${up}${up}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[8],
  height: size[8],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}, opacity ${ease}`,
});
globalStyle(`button.${up}${up}:hover:enabled`, {
  background: tint(color.text, 8),
  color: color.text,
});
globalStyle(`button.${up}${up}:disabled`, {
  opacity: 0.35,
  cursor: "default",
});
globalStyle(`button.${up}${up}[aria-label] > svg.lucide`, {
  width: icon.md,
  height: icon.md,
});

export const pager = style({
  display: "flex",
  justifyContent: "center",
  flexShrink: 0,
  gap: space[2],
  paddingTop: space[3],
});

export const step = style({});
globalStyle(`button.${step}${step}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  height: size[8],
  padding: `0 ${space[3]}`,
  border: "none",
  borderRadius: radius.full,
  background: tint(color.text, 6),
  color: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  transition: `background ${ease}, opacity ${ease}`,
});
globalStyle(`button.${step}${step}:hover:enabled`, { background: color.selected });
globalStyle(`button.${step}${step}:disabled`, { opacity: 0.35, cursor: "default" });
globalStyle(`button.${step}${step} > svg`, { width: icon.sm, height: icon.sm });
