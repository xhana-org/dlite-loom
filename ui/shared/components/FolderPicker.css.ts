import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { mix, tint } from "../tokens/color";
import { bottomSheetGrabber, bottomSheetPull, bottomSheetPullSelectors, dialogScrim } from "../tokens/dialog";
import { responsive } from "../tokens/responsive";
import { vars } from "../tokens/theme.css";
import { treeFocusRing, treeFolderIcon, treeLabel, treeRowButton } from "../tokens/tree";

const { color, font, icon, motion, radius, shadow, size, space, stroke, container } = vars;
const sunken = mix(color.surface, 45, color.bg);
const soft = tint(color.text, 6);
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
    "&::backdrop": dialogScrim,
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

export const crumbsBar = style({
  margin: `${space[2.5]} ${space[4]} ${space[1.5]}`,
  "@media": {
    [compact]: {
      margin: `${space[2]} ${space[3]} ${space[1.5]}`,
    },
  },
});

export const card = style({
  flex: "1 1 auto",
  minHeight: 0,
  margin: `0 ${space[4]} ${space[3]}`,
  padding: space[1.5],
  borderRadius: radius.lg,
  background: color.surface,
  overflowY: "auto",
  overscrollBehavior: "contain",
  scrollbarWidth: "thin",
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
  "@media": {
    [compact]: {
      margin: `0 ${space[3]} ${space[2.5]}`,
    },
  },
});

export const item = style({});
globalStyle(`button.${item}${item}`, {
  ...treeRowButton,
  width: "100%",
  flexShrink: 0,
  transition: `background ${ease}, opacity ${ease}`,
});
globalStyle(`button.${item}${item}:hover:enabled`, {
  background: color.hover,
});
globalStyle(`button.${item}${item}:focus-visible`, {
  boxShadow: treeFocusRing,
});
globalStyle(`button.${item}${item}:disabled`, {
  opacity: 0.45,
  cursor: "default",
});

export const folderIcon = style(treeFolderIcon);
export const label = style(treeLabel);

export const chevron = style({
  width: icon.sm,
  height: icon.sm,
  flexShrink: 0,
  color: color.textMuted,
  opacity: 0.55,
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
  color: color.onAccent,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  cursor: "pointer",
  transition: `background ${ease}, opacity ${ease}`,
});
globalStyle(`${dialog} button.${primaryButton}:hover:enabled`, {
  background: mix(color.text, 14, color.accent),
});
globalStyle(`${dialog} button.${primaryButton}:disabled`, {
  opacity: 0.38,
  cursor: "default",
});
