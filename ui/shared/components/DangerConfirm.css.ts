import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { bottomSheetGrabber, bottomSheetPull, bottomSheetPullSelectors, dialogScrim } from "../tokens/dialog";
import { responsive } from "../tokens/responsive";
import { vars } from "../tokens/theme.css";

const { color, font, icon, motion, radius, shadow, size, space, stroke } = vars;
const compact = responsive.compact;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const rise = keyframes({ from: { transform: "translateY(100%)" } });
const sheetMotion = `${motion.duration.base} ${motion.ease.out}`;

export const dialog = style({
  padding: 0,
  width: "min(360px, calc(100vw - 2rem))",
  background: color.bg,
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius["2xl"],
  boxShadow: shadow.float,
  overflow: "hidden",
  selectors: {
    "&[open]": { display: "flex", flexDirection: "column" },
    "&::backdrop": dialogScrim,
  },
  "@media": {
    [compact]: {
      inset: "auto 0 0",
      width: "100%",
      maxWidth: "none",
      margin: 0,
      border: "none",
      borderRadius: `${radius["3xl"]} ${radius["3xl"]} 0 0`,
      paddingBottom: "env(safe-area-inset-bottom)",
      ...bottomSheetPull(),
      animation: `${rise} ${sheetMotion}`,
      selectors: bottomSheetPullSelectors,
    },
    [`${compact} and ${responsive.reducedMotion}`]: { animation: "none", transition: "none" },
  },
});

export const grabber = style({
  ...bottomSheetGrabber,
  "@media": {
    [compact]: { display: "block" },
  },
});

export const content = style({
  display: "flex",
  alignItems: "center",
  gap: space[3.5],
  padding: `${space[5]} ${space[5]} ${space[4]}`,
  "@media": {
    [compact]: {
      padding: `${space[4]} ${space[5]} ${space[4]}`,
    },
  },
});

export const badge = style({
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[10],
  height: size[10],
  borderRadius: radius.full,
  background: tint(color.danger, 12),
  color: color.danger,
});
globalStyle(`${badge} > svg`, {
  width: icon.lg,
  height: icon.lg,
});

export const headText = style({
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
});

export const title = style({
  margin: 0,
  fontSize: font.size.base,
  fontWeight: font.weight.semibold,
  lineHeight: 1.35,
  color: color.text,
  wordBreak: "keep-all",
});

export const description = style({
  margin: 0,
  fontSize: font.size.sm,
  lineHeight: 1.45,
  color: color.textMuted,
  wordBreak: "keep-all",
});

export const footer = style({
  display: "grid",
  gridTemplateColumns: "1fr 1.6fr",
  gap: space[2],
  padding: `0 ${space[5]} ${space[5]}`,
  "@media": {
    [compact]: {
      padding: `${space[1]} ${space[4]} ${space[4]}`,
    },
  },
});

export const cancelButton = style({});
globalStyle(`${dialog} button.${cancelButton}`, {
  height: size[10],
  padding: `0 ${space[4]}`,
  border: "none",
  borderRadius: radius.full,
  background: tint(color.text, 6),
  color: color.textMuted,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
  "@media": {
    [compact]: {
      height: size[12],
      fontSize: font.size.base,
    },
  },
});
globalStyle(`${dialog} button.${cancelButton}:hover:enabled`, {
  background: tint(color.text, 10),
  color: color.text,
});

export const confirmButton = style({});
globalStyle(`${dialog} button.${confirmButton}`, {
  height: size[10],
  padding: `0 ${space[4]}`,
  border: "none",
  borderRadius: radius.full,
  background: color.danger,
  color: "#ffffff",
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  cursor: "pointer",
  transition: `filter ${ease}, transform ${ease}`,
});
globalStyle(`${dialog} button.${confirmButton}:hover:enabled`, {
  filter: "brightness(1.06)",
});
globalStyle(`${dialog} button.${confirmButton}:active:enabled`, {
  transform: "scale(0.98)",
});
globalStyle(`${dialog} button.${confirmButton}:focus-visible`, {
  outline: "none",
  boxShadow: `0 0 0 ${stroke[2]} ${tint(color.danger, 45)}`,
});

export const holdButton = style({});
globalStyle(`${dialog} button.${holdButton}`, {
  position: "relative",
  height: size[10],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: tint(color.danger, 14),
  color: color.danger,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  overflow: "hidden",
  cursor: "pointer",
  touchAction: "none",
  userSelect: "none",
  WebkitUserSelect: "none",
  WebkitTouchCallout: "none",
  transition: `background ${ease}, transform ${ease}`,
  "@media": {
    [compact]: {
      height: size[12],
      fontSize: font.size.base,
    },
  },
});
globalStyle(`${dialog} button.${holdButton}:hover:enabled`, {
  background: tint(color.danger, 20),
});
globalStyle(`${dialog} button.${holdButton}[data-holding=yes]`, {
  transform: "scale(0.98)",
});
globalStyle(`${dialog} button.${holdButton}:focus-visible`, {
  outline: "none",
  boxShadow: `0 0 0 ${stroke[2]} ${tint(color.danger, 45)}`,
});

const holdLayerBase = {
  position: "absolute" as const,
  inset: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  paddingInline: space[4],
  whiteSpace: "nowrap" as const,
  pointerEvents: "none" as const,
};

export const holdBase = style({
  ...holdLayerBase,
  color: color.danger,
});

export const holdFill = style({
  ...holdLayerBase,
  background: color.danger,
  color: "#ffffff",
  clipPath: "inset(0 calc((1 - var(--hold-progress, 0)) * 100%) 0 0)",
  transition: `clip-path 180ms ${motion.ease.out}`,
  selectors: {
    [`${holdButton}[data-holding=yes] &`]: {
      transition: "none",
    },
  },
  "@media": {
    [responsive.reducedMotion]: { transition: "none" },
  },
});
