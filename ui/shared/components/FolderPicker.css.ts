import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { mix, tint } from "../tokens/color";
import { responsive } from "../tokens/responsive";
import { vars } from "../tokens/theme.css";

const { color, font, icon, motion, radius, shadow, size, space, stroke, container } = vars;
const sunken = mix(color.surface, 45, color.bg);
const soft = tint(color.text, 6);
const cardBg = tint(color.raised, 35);
const divide = `${stroke[1]} solid ${tint(color.text, 8)}`;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const compact = responsive.compact;
const rise = keyframes({ from: { transform: "translateY(100%)" } });
const sheetMotion = `${motion.duration.base} ${motion.ease.out}`;

export const dialog = style({
  padding: 0,
  width: container["2xl"],
  height: "min(620px, 84dvh)",
  background: sunken,
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius["3xl"],
  boxShadow: shadow.float,
  overflow: "hidden",
  selectors: {
    "&[open]": { display: "flex", flexDirection: "column" },
    "&::backdrop": { background: `rgb(from ${color.bg} r g b / 0.76)` },
  },
  "@media": {
    [compact]: {
      inset: "auto 0 0",
      width: "100%",
      maxWidth: "none",
      height: "84dvh",
      maxHeight: "92dvh",
      margin: 0,
      border: "none",
      borderRadius: `${radius["3xl"]} ${radius["3xl"]} 0 0`,
      paddingBottom: "env(safe-area-inset-bottom)",
      animation: `${rise} ${sheetMotion}`,
    },
    [`${compact} and ${responsive.reducedMotion}`]: { animation: "none" },
  },
});

export const header = style({
  display: "flex",
  alignItems: "center",
  gap: space[2.5],
  minHeight: size[12],
  padding: `${space[2.5]} ${space[3]} ${space[2.5]} ${space[4]}`,
  borderBottom: divide,
  flexShrink: 0,
  "@media": {
    [compact]: {
      padding: `${space[2]} ${space[2.5]} ${space[2]} ${space[3.5]}`,
    },
  },
});

export const badge = style({
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  flexShrink: 0,
  borderRadius: radius.lg,
  background: soft,
  color: color.accent,
});
globalStyle(`${badge} > svg`, { width: icon.md, height: icon.md });

export const title = style({
  flex: 1,
  minWidth: 0,
  fontSize: font.size.base,
  fontWeight: font.weight.semibold,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const closeButton = style({});
globalStyle(`${dialog} button.${closeButton}`, {
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  flexShrink: 0,
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
  "@media": { [compact]: { width: size[10], height: size[10] } },
});
globalStyle(`${dialog} button.${closeButton}:hover:enabled`, {
  background: soft,
  color: color.text,
});
globalStyle(`${dialog} button.${closeButton} > svg`, {
  width: icon.lg,
  height: icon.lg,
});

export const toolbar = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  padding: `${space[3]} ${space[4]} ${space[2]}`,
  flexShrink: 0,
  "@media": {
    [compact]: {
      flexWrap: "wrap",
      padding: `${space[2.5]} ${space[3]} ${space[2]}`,
    },
  },
});

export const navChip = style({});
globalStyle(`${dialog} button.${navChip}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  height: size[8],
  padding: `0 ${space[3]}`,
  flexShrink: 0,
  border: "none",
  borderRadius: radius.full,
  background: soft,
  color: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  transition: `background ${ease}, opacity ${ease}`,
});
globalStyle(`${dialog} button.${navChip}:hover:enabled`, {
  background: color.selected,
});
globalStyle(`${dialog} button.${navChip}:disabled`, {
  opacity: 0.35,
  cursor: "default",
});
globalStyle(`${dialog} button.${navChip} > svg`, {
  width: icon.sm,
  height: icon.sm,
  color: color.textMuted,
});

export const pathBar = style({
  flex: "1 1 12rem",
  minWidth: 0,
  margin: 0,
  padding: `${space[1.5]} ${space[3]}`,
  borderRadius: radius.full,
  background: color.bg,
  border: `${stroke[1]} solid ${tint(color.text, 8)}`,
  color: color.textMuted,
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  direction: "rtl",
  textAlign: "left",
});

export const body = style({
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  overscrollBehavior: "contain",
  padding: `${space[1]} ${space[4]} ${space[3]}`,
  "@media": {
    [compact]: {
      padding: `${space[1]} ${space[3]} ${space[3]}`,
    },
  },
});

export const card = style({
  display: "flex",
  flexDirection: "column",
  padding: space[1.5],
  borderRadius: radius.xl,
  background: cardBg,
  gap: space[0.5],
});

export const item = style({});
globalStyle(`${dialog} button.${item}`, {
  display: "flex",
  alignItems: "center",
  gap: space[2.5],
  width: "100%",
  minHeight: size[10],
  padding: `${space[1.5]} ${space[3]}`,
  border: "none",
  borderRadius: radius.lg,
  background: "transparent",
  color: color.text,
  fontSize: font.size.sm,
  textAlign: "left",
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`${dialog} button.${item}:hover:enabled`, {
  background: color.selected,
});
globalStyle(`${dialog} button.${item}:disabled`, {
  opacity: 0.5,
  cursor: "default",
});

export const fileRow = style({
  display: "flex",
  alignItems: "center",
  gap: space[2.5],
  width: "100%",
  minHeight: size[10],
  padding: `${space[1.5]} ${space[3]}`,
  borderRadius: radius.lg,
  color: color.textMuted,
  fontSize: font.size.sm,
});

export const folderIcon = style({
  width: icon.md,
  height: icon.md,
  flexShrink: 0,
  color: color.accent,
});

export const fileIcon = style({
  width: icon.md,
  height: icon.md,
  flexShrink: 0,
  color: color.textMuted,
});

export const itemLabel = style({
  flex: 1,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const chevron = style({
  width: icon.sm,
  height: icon.sm,
  flexShrink: 0,
  color: color.textMuted,
  opacity: 0.65,
});

export const divider = style({
  height: stroke[1],
  margin: `${space[1.5]} ${space[2]}`,
  background: tint(color.text, 8),
});

export const empty = style({
  margin: 0,
  padding: `${space[6]} ${space[3]}`,
  textAlign: "center",
  color: color.textMuted,
  fontSize: font.size.sm,
});

export const status = style({
  margin: `${space[2]} 0 0`,
  paddingInline: space[2],
  fontSize: font.size.xs,
  color: color.textMuted,
  selectors: {
    "&[data-error=yes]": { color: color.danger },
  },
});

export const footer = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  padding: `${space[3]} ${space[4]}`,
  borderTop: divide,
  flexShrink: 0,
  "@media": {
    [compact]: {
      padding: `${space[2.5]} ${space[3]}`,
    },
  },
});

export const spacer = style({ flex: 1 });

export const ghostButton = style({});
globalStyle(`${dialog} button.${ghostButton}`, {
  height: size[10],
  padding: `0 ${space[4]}`,
  border: "none",
  borderRadius: radius.full,
  background: soft,
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  transition: `background ${ease}`,
});
globalStyle(`${dialog} button.${ghostButton}:hover:enabled`, {
  background: color.selected,
});

export const primaryButton = style({});
globalStyle(`${dialog} button.${primaryButton}`, {
  height: size[10],
  padding: `0 ${space[4]}`,
  border: "none",
  borderRadius: radius.full,
  background: color.accent,
  color: color.ink,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  cursor: "pointer",
  transition: `background ${ease}, opacity ${ease}`,
});
globalStyle(`${dialog} button.${primaryButton}:hover:enabled`, {
  background: color.focus,
});
globalStyle(`${dialog} button.${primaryButton}:disabled`, {
  opacity: 0.38,
  cursor: "default",
});
