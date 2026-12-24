import { createGlobalVar, globalStyle, keyframes, style } from "@vanilla-extract/css";
import { SHEET_CENTER_X, SHEET_CENTER_Y } from "../../../shared/interactions/sheetPlace";
import { tint } from "../../../shared/tokens/color";
import { bottomSheetGrabber, bottomSheetPull, bottomSheetPullSelectors, dialogScrim } from "../../../shared/tokens/dialog";
import { glassSurface } from "../../../shared/tokens/glass";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, size, space, stroke } = vars;
const compact = responsive.compact;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const slideEase = `${motion.duration.base} ${motion.ease.out}`;

/** CSS custom properties set imperatively on the track for active tab position and live finger drag. */
export const tabIndex = "--options-tab";
export const dragOffset = "--options-drag";
const dragOffsetVar = createGlobalVar("options-drag", { syntax: "<length>", inherits: false, initialValue: "0px" });

const rise = keyframes({ from: { transform: "translateY(100%)" } });
const enter = keyframes({ from: { opacity: 0, transform: "translateY(8px) scale(0.985)" } });

/** Glass dialog for secondary ACP session options, modeled after QuestionSheet:
 * centered over its anchor pane on desktop/tablet and a swipeable bottom sheet on mobile. */
export const sheet = style({
  position: "fixed",
  inset: "auto",
  left: `var(${SHEET_CENTER_X}, 50vw)`,
  top: `var(${SHEET_CENTER_Y}, 50dvh)`,
  translate: "-50% -50%",
  margin: 0,
  width: `min(calc(100vw - ${space[8]}), 540px)`,
  maxWidth: "100%",
  maxHeight: "min(640px, 84dvh)",
  padding: 0,
  boxSizing: "border-box",
  overflow: "hidden",
  outline: "none",
  ...glassSurface({ alpha: 0.76, blur: vars.glass.blur.xl, borderAlpha: 13 }),
  color: color.text,
  borderRadius: radius["2xl"],
  selectors: {
    "&[open]": {
      display: "flex",
      flexDirection: "column",
      animation: `${enter} ${motion.duration.enter} ${motion.ease.out}`,
    },
    "&::backdrop": dialogScrim,
  },
  "@media": {
    [responsive.reducedMotion]: {
      selectors: { "&[open]": { animation: "none" } },
    },
    [compact]: {
      left: 0,
      right: 0,
      top: "auto",
      bottom: 0,
      translate: "none",
      width: "100%",
      maxWidth: "none",
      minHeight: "48dvh",
      maxHeight: "86dvh",
      border: "none",
      borderTop: `${stroke[1]} solid ${tint(color.text, 14)}`,
      borderRadius: `${radius["3xl"]} ${radius["3xl"]} 0 0`,
      paddingBottom: `calc(${space[4]} + env(safe-area-inset-bottom))`,
      ...bottomSheetPull(),
      selectors: {
        "&[open]": { animation: `${rise} ${slideEase}` },
        ...bottomSheetPullSelectors,
      },
    },
    [`${compact} and ${responsive.reducedMotion}`]: {
      transition: "none",
      selectors: { "&[open]": { animation: "none" } },
    },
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
  gap: space[2],
  flex: "0 0 auto",
  padding: `${space[3.5]} ${space[5]} ${space[3]}`,
  borderBottom: `${stroke[1]} solid ${tint(color.text, 10)}`,
  "@media": {
    [compact]: { padding: `${space[2]} ${space[4]} ${space[2.5]}` },
  },
});

export const heading = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[2],
  minWidth: 0,
  marginInlineEnd: "auto",
});

export const headerIcon = style({
  display: "inline-flex",
  alignItems: "center",
  flex: "none",
  color: color.accent,
});
globalStyle(`${headerIcon} > svg.lucide`, { width: icon.md, height: icon.md });

export const title = style({
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  color: color.text,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const close = style({
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  flex: "none",
  padding: 0,
  border: 0,
  borderRadius: radius.full,
  background: tint(color.text, 6),
  color: color.textMuted,
  cursor: "pointer",
  outline: "none",
  transition: `background ${ease}, color ${ease}`,
  selectors: {
    "&:enabled:hover": { background: tint(color.text, 12), color: color.text },
    "&:focus-visible": { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 40)}` },
  },
  "@media": {
    [compact]: { display: "none" },
  },
});
globalStyle(`${close} > svg.lucide`, { width: icon.md, height: icon.md });

/** Horizontal tab strip when there are multiple option groups. */
export const tabs = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  flex: "0 0 auto",
  overflowX: "auto",
  scrollbarWidth: "none",
  padding: `${space[2.5]} ${space[5]} 0`,
  selectors: {
    "&::-webkit-scrollbar": { display: "none" },
  },
  "@media": {
    [compact]: { padding: `${space[2]} ${space[4]} 0` },
  },
});

export const tab = style({
  flex: "0 0 auto",
  height: size[8],
  padding: `0 ${space[3]}`,
  border: 0,
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  font: "inherit",
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  whiteSpace: "nowrap",
  cursor: "pointer",
  outline: "none",
  transition: `background ${ease}, color ${ease}`,
  selectors: {
    "&:hover": { background: tint(color.text, 6), color: color.text },
    "&[aria-selected=true]": {
      background: tint(color.accent, 15),
      color: color.accent,
      fontWeight: font.weight.semibold,
    },
    "&:focus-visible": { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 35)}` },
  },
});

export const viewport = style({
  position: "relative",
  flex: "1 1 auto",
  minHeight: 0,
  overflow: "hidden",
  touchAction: "pan-y",
});

export const track = style({
  display: "flex",
  height: "100%",
  transform: `translateX(calc(var(${tabIndex}, 0) * -100% + ${dragOffsetVar}))`,
  transition: `transform ${slideEase}`,
  willChange: "transform",
  selectors: {
    "&[data-dragging=true]": { transition: "none" },
  },
  "@media": {
    [responsive.reducedMotion]: { transition: "none" },
  },
});

export const slide = style({
  flex: "0 0 100%",
  minWidth: 0,
  maxHeight: "100%",
  overflowY: "auto",
  boxSizing: "border-box",
  padding: `${space[4]} ${space[5]} ${space[5]}`,
  scrollbarWidth: "thin",
  "@media": {
    [compact]: { padding: `${space[3]} ${space[4]} ${space[3]}` },
  },
});

export const description = style({
  margin: `0 0 ${space[3]}`,
  fontSize: font.size.xs,
  color: color.textMuted,
  lineHeight: 1.5,
  wordBreak: "keep-all",
  overflowWrap: "anywhere",
});

export const options = style({
  display: "grid",
  gap: space[2],
});

/** Borderless tinted choice card matching QuestionSheet. */
export const choice = style({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) auto",
  alignItems: "center",
  columnGap: space[3],
  width: "100%",
  minHeight: size[12],
  boxSizing: "border-box",
  padding: `${space[3]} ${space[4]}`,
  border: 0,
  borderRadius: radius.xl,
  background: tint(color.text, 4),
  color: color.text,
  font: "inherit",
  fontSize: font.size.sm,
  lineHeight: 1.4,
  textAlign: "start",
  overflowWrap: "anywhere",
  cursor: "pointer",
  outline: "none",
  transition: `background ${ease}, transform ${ease}, opacity ${ease}`,
  selectors: {
    "&:enabled:hover": { background: tint(color.text, 8) },
    "&:enabled:active": { transform: "scale(0.992)" },
    "&:disabled": { opacity: 0.45, cursor: "default" },
    "&[aria-checked=true]": {
      background: tint(color.accent, 13),
      fontWeight: font.weight.semibold,
    },
    "&:focus-visible": { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 35)}` },
  },
  "@media": {
    [compact]: {
      minHeight: "50px",
      padding: `${space[3]} ${space[3.5]}`,
    },
  },
});

export const choiceBody = style({
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
  minWidth: 0,
});

export const choiceNote = style({
  fontSize: font.size.xs,
  fontWeight: font.weight.normal,
  color: color.textMuted,
  lineHeight: 1.4,
});

export const check = style({
  display: "grid",
  placeItems: "center",
  width: size[6.5],
  height: size[6.5],
  borderRadius: radius.full,
  border: `${stroke[1]} solid ${tint(color.text, 18)}`,
  color: "transparent",
  flex: "none",
  transition: `background ${ease}, border-color ${ease}, color ${ease}`,
});
globalStyle(`${choice}[aria-checked=true] ${check}`, {
  background: color.accent,
  borderColor: color.accent,
  color: color.onAccent,
});
globalStyle(`${check} > svg.lucide`, { width: icon.sm, height: icon.sm, strokeWidth: 2.75 });
