import { globalStyle, style } from "@vanilla-extract/css";
import { mix, tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, palette, radius, size, space, stroke } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const frame = style({
  width: "100%",
  minHeight: 0,
  flex: 1,
  border: 0,
  // The place it stands in lays the ground; the view draws only on it.
  background: "transparent",
});

export const list = style({
  display: "flex",
  flexDirection: "column",
  gap: space[3],
  flex: 1,
  minHeight: 0,
  padding: space[3],
  overflow: "auto",
  color: color.textMuted,
  fontSize: font.size.sm,
});
globalStyle(`${list} strong`, { color: color.text });

export const header = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  paddingInline: space[1],
});

export const heading = style({
  fontSize: font.size.base,
  fontWeight: font.weight.semibold,
  color: color.text,
});

export const count = style({
  minWidth: size[5.5],
  padding: `0 ${space[1.5]}`,
  borderRadius: radius.full,
  background: tint(color.text, 8),
  color: color.textMuted,
  fontSize: font.size.xs,
  fontFamily: font.family.mono,
  fontVariantNumeric: "tabular-nums",
  textAlign: "center",
});

export const cards = style({
  display: "flex",
  flexDirection: "column",
  gap: space[1.5],
});

export const card = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  paddingRight: space[1.5],
  borderRadius: radius.lg,
  background: color.surface,
  transition: `background ${ease}`,
  selectors: {
    "&:hover": { background: color.hover },
  },
});

export const cardOpen = style({});
globalStyle(`button.${cardOpen}${cardOpen}`, {
  flex: 1,
  minWidth: 0,
  display: "flex",
  alignItems: "center",
  gap: space[2.5],
  padding: `${space[2.5]} ${space[3]}`,
  border: "none",
  borderRadius: radius.lg,
  background: "transparent",
  color: color.text,
  textAlign: "left",
  cursor: "pointer",
});

export const cardIconWrap = style({
  position: "relative",
  flexShrink: 0,
  width: size[9],
  height: size[9],
});

export const cardIcon = style({
  display: "grid",
  placeItems: "center",
  width: "100%",
  height: "100%",
  overflow: "hidden",
  borderRadius: radius.lg,
  background: mix(palette.violet, 20, color.surface),
  color: palette.violet,
  selectors: {
    "&[data-image='yes']": { background: "transparent" },
  },
});
globalStyle(`.${cardIcon} > svg.lucide`, { width: icon.md, height: icon.md });

export const cardIconImg = style({
  width: "100%",
  height: "100%",
  display: "block",
  objectFit: "cover",
  pointerEvents: "none",
});

export const liveDot = style({
  position: "absolute",
  top: space[0.5],
  right: space[0.5],
  width: size[2],
  height: size[2],
  borderRadius: radius.full,
  background: color.success,
  boxShadow: `0 0 0 ${stroke[2]} ${color.surface}`,
});

export const cardMeta = style({
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
});

export const cardName = style({
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  color: color.text,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const cardAddr = style({
  fontSize: font.size.xs,
  fontFamily: font.family.mono,
  color: color.textMuted,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const pinBtn = style({});
globalStyle(`button.${pinBtn}${pinBtn}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[8],
  height: size[8],
  padding: 0,
  border: "none",
  borderRadius: radius.md,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${pinBtn}${pinBtn}:hover`, {
  background: tint(color.text, 8),
  color: color.text,
});
globalStyle(`button.${pinBtn}${pinBtn}[data-pinned=yes]`, {
  color: palette.gold,
});
globalStyle(`button.${pinBtn}${pinBtn}[data-pinned=yes] > svg.lucide`, {
  fill: "currentColor",
});
globalStyle(`button.${pinBtn}${pinBtn} > svg.lucide`, {
  width: icon.md,
  height: icon.md,
});

export const empty = style({
  margin: 0,
  padding: `${space[6]} ${space[3]}`,
  borderRadius: radius.lg,
  background: color.surface,
  textAlign: "center",
  color: color.textMuted,
  fontSize: font.size.sm,
});

export const folderBtn = style({});
globalStyle(`button.${folderBtn}${folderBtn}`, {
  marginTop: "auto",
  display: "flex",
  alignItems: "center",
  gap: space[2],
  padding: `${space[2]} ${space[2.5]}`,
  border: "none",
  borderRadius: radius.md,
  background: tint(color.text, 4),
  color: color.textMuted,
  textAlign: "left",
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${folderBtn}${folderBtn}:hover`, {
  background: tint(color.text, 8),
  color: color.text,
});
globalStyle(`button.${folderBtn}${folderBtn} > svg.lucide`, {
  width: icon.md,
  height: icon.md,
  flexShrink: 0,
});

export const item = style({});
globalStyle(`button.${item}${item}`, {
  background: color.surface,
  textAlign: "left",
  padding: space[3],
  borderRadius: radius.md,
  color: color.text,
  fontFamily: font.family.mono,
  cursor: "pointer",
  overflowWrap: "anywhere",
});
globalStyle(`button.${item}${item}:hover`, { background: color.hover });

export const path = style({
  minWidth: 0,
  flex: 1,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: font.size.xs,
  fontFamily: font.family.mono,
  userSelect: "text",
});

export const notice = style({ padding: space[3], color: color.textMuted, fontSize: font.size.xs });
