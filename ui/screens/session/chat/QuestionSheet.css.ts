import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { backdrop } from "../../../shared/components/Dialog.css";
import { SHEET_CENTER_X, SHEET_CENTER_Y } from "../../../shared/interactions/sheetPlace";
import { SHEET_PULL_VAR } from "../../../shared/interactions/sheetPull";
import { tint } from "../../../shared/tokens/color";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, shadow, size, space, stroke, zIndex } = vars;
const compact = responsive.compact;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const slideEase = `${motion.duration.base} ${motion.ease.out}`;

/** CSS custom property names set imperatively on the track for slide position and live finger drag. */
export const stepIndex = "--question-step";
export const dragOffset = "--question-drag";

const rise = keyframes({ from: { transform: "translateY(100%)" } });
const enter = keyframes({ from: { opacity: 0, transform: "translateY(8px) scale(0.985)" } });
const checkPop = keyframes({
  "0%": { opacity: 0, transform: "scale(0.35) rotate(-14deg)" },
  "65%": { opacity: 1, transform: "scale(1.18) rotate(3deg)" },
  "100%": { opacity: 1, transform: "scale(1) rotate(0deg)" },
});
const dangerBreath = keyframes({
  "0%, 100%": { opacity: 0.38, transform: "scale(0.92)" },
  "50%": { opacity: 1, transform: "scale(1.14)" },
});

/** User-side pending chat bubble at the bottom of the feed while the sheet is minimized. */
export const reopenWrap = style({
  display: "flex",
  justifyContent: "flex-end",
  marginBlock: space[2.5],
});

export const reopenPill = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  maxWidth: "94%",
  padding: `${space[1.5]} ${space[2]}`,
  borderRadius: `${radius["2xl"]} ${radius.sm} ${radius["2xl"]} ${radius["2xl"]}`,
  background: color.selected,
  border: `${stroke[1]} dashed ${tint(color.accent, 45)}`,
  animation: `${enter} ${motion.duration.enter} ${motion.ease.out}`,
  "@media": {
    [responsive.reducedMotion]: { animation: "none" },
  },
});

export const reopenTrigger = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[2],
  height: size[8],
  padding: `0 ${space[2.5]}`,
  border: 0,
  borderRadius: radius.full,
  background: "transparent",
  color: color.text,
  font: "inherit",
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  cursor: "pointer",
  outline: "none",
  whiteSpace: "nowrap",
  transition: `background ${ease}`,
  selectors: {
    "&:hover": { background: tint(color.text, 8) },
    "&:focus-visible": { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 40)}` },
  },
});
globalStyle(`${reopenTrigger} > svg.lucide`, { width: icon.md, height: icon.md, color: color.accent, flex: "none" });

export const reopenDismiss = style({
  display: "grid",
  placeItems: "center",
  width: size[7],
  height: size[7],
  padding: 0,
  border: 0,
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  outline: "none",
  flex: "none",
  transition: `background ${ease}, color ${ease}`,
  selectors: {
    "&:enabled:hover": { background: tint(color.text, 10), color: color.text },
    "&:disabled": { opacity: 0.4, cursor: "default" },
    "&:focus-visible": { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 40)}` },
  },
});
globalStyle(`${reopenDismiss} > svg.lucide`, { width: icon.sm, height: icon.sm });

/** Spacious glass dialog centered over its anchor pane and clamped to the viewport on desktop/tablet;
 * full-width bottom sheet on mobile. */
export const sheet = style({
  position: "fixed",
  inset: "auto",
  left: `var(${SHEET_CENTER_X}, 50vw)`,
  top: `var(${SHEET_CENTER_Y}, 50dvh)`,
  translate: "-50% -50%",
  margin: 0,
  width: `min(calc(100vw - ${space[8]}), 720px)`,
  maxWidth: "100%",
  minHeight: "420px",
  maxHeight: "min(760px, 86dvh)",
  padding: 0,
  boxSizing: "border-box",
  overflow: "hidden",
  outline: "none",
  background: `rgb(from ${color.surface} r g b / .76)`,
  WebkitBackdropFilter: "blur(24px) saturate(1.4)",
  backdropFilter: "blur(24px) saturate(1.4)",
  color: color.text,
  border: `${stroke[1]} solid ${tint(color.text, 13)}`,
  borderRadius: radius["2xl"],
  boxShadow: `${shadow.float}, inset 0 1px 0 ${tint(color.text, 10)}`,
  selectors: {
    "&[open]": {
      display: "flex",
      flexDirection: "column",
      animation: `${enter} ${motion.duration.enter} ${motion.ease.out}`,
    },
    "&::backdrop": { background: backdrop },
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
      minHeight: "62dvh",
      maxHeight: "90dvh",
      border: "none",
      borderTop: `${stroke[1]} solid ${tint(color.text, 14)}`,
      borderRadius: `${radius["3xl"]} ${radius["3xl"]} 0 0`,
      paddingBottom: `calc(${space[4]} + env(safe-area-inset-bottom))`,
      transform: `translateY(var(${SHEET_PULL_VAR}, 0px))`,
      transition: `transform ${slideEase}`,
      selectors: {
        "&[open]": { animation: `${rise} ${slideEase}` },
        "&[data-pulling]": { transition: "none" },
        "&[data-leaving]": { transform: "translateY(100%)" },
      },
    },
    [`${compact} and ${responsive.reducedMotion}`]: {
      transition: "none",
      selectors: { "&[open]": { animation: "none" } },
    },
  },
});

/** Top drag indicator pill, shown on mobile bottom sheet only. */
export const grabber = style({
  display: "none",
  flex: "0 0 auto",
  alignSelf: "center",
  width: size[10],
  height: size[1],
  marginTop: space[2],
  borderRadius: radius.full,
  background: tint(color.text, 22),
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

export const counter = style({
  flex: "none",
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  color: color.textMuted,
  fontVariantNumeric: "tabular-nums",
});

export const by = style({
  flex: "none",
  fontSize: font.size.xs,
  color: color.text,
  background: tint(color.text, 8),
  borderRadius: radius.full,
  padding: `${space[0.5]} ${space[2]}`,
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
    "&:disabled": { opacity: 0.4, cursor: "default" },
    "&:focus-visible": { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 40)}` },
  },
  "@media": {
    [compact]: { display: "none" },
  },
});
globalStyle(`${close} > svg.lucide`, { width: icon.md, height: icon.md });

/** Clipping viewport for the horizontal step carousel; anchors stationary left/right chevrons. */
export const viewport = style({
  position: "relative",
  flex: "1 1 auto",
  minHeight: 0,
  overflow: "hidden",
  touchAction: "pan-y",
});

/** Flex track holding every step side-by-side so swiping follows the finger smoothly. */
export const track = style({
  display: "flex",
  height: "100%",
  transform: `translateX(calc(var(${stepIndex}, 0) * -100% + var(${dragOffset}, 0px)))`,
  transition: `transform ${slideEase}`,
  willChange: "transform",
  selectors: {
    "&[data-dragging=true]": { transition: "none" },
  },
  "@media": {
    [responsive.reducedMotion]: { transition: "none" },
  },
});

/** One question slide inside the track; scrolls vertically if its content is tall. */
export const slide = style({
  flex: "0 0 100%",
  minWidth: 0,
  maxHeight: "100%",
  overflowY: "auto",
  boxSizing: "border-box",
  padding: `${space[5]} ${space[6]} ${space[3]}`,
  scrollbarWidth: "thin",
  "@media": {
    [compact]: { padding: `${space[3.5]} ${space[4]} ${space[3]}` },
  },
});

/** Question header block: centered question with optional rationale below. */
export const questionBlock = style({
  marginBottom: space[5],
  "@media": {
    [compact]: { marginBottom: space[4] },
  },
});

/** Stationary left/right step chevrons anchored in the viewport so they stay still while slides animate. */
export const chevron = style({
  position: "absolute",
  top: space[5],
  zIndex: zIndex.above,
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  padding: 0,
  border: 0,
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  outline: "none",
  transition: `background ${ease}, color ${ease}, opacity ${ease}`,
  selectors: {
    "&[data-side=prev]": { left: space[6] },
    "&[data-side=next]": { right: space[6] },
    "&:enabled:hover": { background: tint(color.text, 8), color: color.text },
    "&:disabled": { opacity: 0.22, cursor: "default" },
    "&:focus-visible": { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 40)}` },
  },
  "@media": {
    [compact]: {
      top: space[3.5],
      width: size[9],
      height: size[9],
      selectors: {
        "&[data-side=prev]": { left: space[4] },
        "&[data-side=next]": { right: space[4] },
      },
    },
  },
});
globalStyle(`${chevron} > svg.lucide`, { width: icon.lg, height: icon.lg });

export const question = style({
  margin: 0,
  minHeight: size[8],
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  textAlign: "center",
  fontSize: font.size.base,
  fontWeight: font.weight.semibold,
  lineHeight: 1.45,
  wordBreak: "keep-all",
  overflowWrap: "anywhere",
  userSelect: "text",
  selectors: {
    "&[data-inset=true]": { paddingInline: `calc(${size[8]} + ${space[2]})` },
  },
  "@media": {
    [compact]: {
      minHeight: size[9],
      selectors: {
        "&[data-inset=true]": { paddingInline: `calc(${size[9]} + ${space[2]})` },
      },
    },
  },
});

/** Quiet rationale text directly beneath the question. */
export const why = style({
  margin: `${space[2]} auto 0`,
  textAlign: "center",
  fontSize: font.size.xs,
  color: color.textMuted,
  lineHeight: 1.5,
  wordBreak: "keep-all",
  overflowWrap: "anywhere",
  userSelect: "text",
});

export const options = style({
  display: "grid",
  gap: space[2.5],
  "@media": {
    [compact]: { gap: space[2] },
  },
});

/** One selectable option card — borderless surface tint for hover and selection. */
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
  transition: `background ${ease}, transform ${ease}`,
  selectors: {
    "&:hover": {
      background: tint(color.text, 8),
    },
    "&:active": {
      transform: "scale(0.992)",
    },
    "&[aria-checked=true]": {
      background: tint(color.accent, 13),
      fontWeight: font.weight.semibold,
    },
    "&:focus-visible": {
      boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 35)}`,
    },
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
  flexWrap: "wrap",
  alignItems: "center",
  gap: `${space[1]} ${space[2]}`,
  minWidth: 0,
});

export const choiceText = style({
  overflowWrap: "anywhere",
});
globalStyle(`${choice}[data-marked=yes] ${choiceText}`, {
  color: color.accent,
});

export const badge = style({
  flex: "none",
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  lineHeight: 1.2,
  padding: `2px ${space[2]}`,
  borderRadius: radius.full,
  background: tint(color.accent, 15),
  color: color.accent,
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

/** Quiet trigger for custom text / custom model picker. */
export const ownLine = style({
  background: "transparent",
  color: color.textMuted,
  selectors: {
    "&:hover": {
      color: color.text,
      background: tint(color.text, 6),
    },
    "&[aria-checked=true]": {
      color: color.text,
      background: tint(color.accent, 13),
    },
  },
});
globalStyle(`${ownLine} > svg.lucide`, { width: icon.md, height: icon.md, flex: "none" });

/** Custom free-text box with an in-field bottom-right confirm button. */
export const ownBox = style({
  position: "relative",
});

export const own = style({
  display: "block",
  width: "100%",
  minHeight: "104px",
  maxHeight: "30dvh",
  boxSizing: "border-box",
  padding: `${space[3]} ${space[3.5]} ${space[12]}`,
  border: 0,
  borderRadius: radius.xl,
  background: tint(color.text, 7),
  color: color.text,
  font: "inherit",
  fontSize: font.size.sm,
  lineHeight: 1.5,
  resize: "none",
  fieldSizing: "content",
  outline: "none",
  selectors: {
    "&:focus-visible": {
      boxShadow: `inset 0 0 0 ${stroke[1]} ${tint(color.text, 25)}`,
    },
    "&::placeholder": { color: color.textMuted },
  },
} as Parameters<typeof style>[0]);

export const ownDone = style({
  position: "absolute",
  right: space[2.5],
  bottom: space[2.5],
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  height: size[8],
  padding: `0 ${space[3]}`,
  border: 0,
  borderRadius: radius.full,
  background: color.accent,
  color: color.onAccent,
  font: "inherit",
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  cursor: "pointer",
  outline: "none",
  transition: `filter ${ease}, opacity ${ease}`,
  selectors: {
    "&:enabled:hover": { filter: "brightness(1.08)" },
    "&:disabled": { opacity: 0.35, cursor: "default" },
    "&:focus-visible": { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 40)}` },
  },
});
globalStyle(`${ownDone} > svg.lucide`, { width: icon.sm, height: icon.sm, strokeWidth: 2.5 });

/** Bottom row inside the sheet: Morse-code step dots dead-center, submit icon button on the right. */
export const bottomBar = style({
  display: "grid",
  gridTemplateColumns: "1fr auto 1fr",
  alignItems: "center",
  flex: "0 0 auto",
  minHeight: size[12],
  padding: `${space[2]} ${space[5]} ${space[3.5]}`,
  "@media": {
    [compact]: { padding: `${space[2]} ${space[4]} ${space[2]}` },
  },
});

/** Compact Morse-code style step indicator centered in the bottom bar. */
export const dots = style({
  gridColumn: 2,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1],
});

/** Round accent icon button for submitting, right-aligned on the same row as the dots. */
export const submitButton = style({
  gridColumn: 3,
  justifySelf: "end",
  display: "grid",
  placeItems: "center",
  width: size[10],
  height: size[10],
  padding: 0,
  border: 0,
  borderRadius: radius.full,
  background: color.accent,
  color: color.onAccent,
  cursor: "pointer",
  outline: "none",
  opacity: 0,
  visibility: "hidden",
  pointerEvents: "none",
  transition: `opacity ${ease}, filter ${ease}`,
  selectors: {
    "&[data-shown=true]": {
      opacity: 1,
      visibility: "visible",
      pointerEvents: "auto",
    },
    "&[data-shown=true]:enabled:hover": { filter: "brightness(1.08)" },
    "&[data-shown=true]:disabled": { opacity: 0.35, cursor: "default" },
    "&:focus-visible": { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 40)}` },
  },
  "@media": {
    [compact]: {
      width: size[12],
      height: size[12],
    },
  },
});
globalStyle(`${submitButton} > svg.lucide`, { width: icon.md, height: icon.md, strokeWidth: 2.25 });

export const dotButton = style({
  display: "grid",
  placeItems: "center",
  minWidth: "20px",
  height: "24px",
  padding: `0 ${space[0.5]}`,
  border: 0,
  borderRadius: radius.full,
  background: "transparent",
  cursor: "pointer",
  outline: "none",
  selectors: {
    "&:focus-visible": { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 35)}` },
  },
});

/** Small dot for incomplete steps (textMuted); elongates into an accent dash for the current step.
 * On the last step, unanswered steps warn with a breathing danger color. */
export const dotMark = style({
  display: "block",
  width: "6px",
  height: "6px",
  borderRadius: radius.full,
  background: color.textMuted,
  opacity: 0.48,
  transition: `width ${slideEase}, background ${ease}, opacity ${ease}`,
});
globalStyle(`${dotButton}[data-state=current] ${dotMark}`, {
  width: "20px",
  background: color.accent,
  opacity: 1,
});
globalStyle(`${dotButton}[data-state=pending]:hover ${dotMark}`, {
  opacity: 0.85,
});
globalStyle(`${dotButton}[data-warn=true] ${dotMark}`, {
  background: color.danger,
  opacity: 1,
  animation: `${dangerBreath} 1.5s ${motion.ease.inOut} infinite`,
  "@media": {
    [responsive.reducedMotion]: { animation: "none" },
  },
});

/** White check mark with pop-in animation for completed steps. */
export const dotCheck = style({
  display: "grid",
  placeItems: "center",
  color: color.text,
  animation: `${checkPop} ${motion.duration.base} ${motion.ease.out}`,
  "@media": {
    [responsive.reducedMotion]: { animation: "none" },
  },
});
globalStyle(`${dotCheck} > svg.lucide`, { width: "13px", height: "13px", strokeWidth: 3 });
