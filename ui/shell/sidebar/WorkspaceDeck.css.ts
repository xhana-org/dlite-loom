import { createGlobalVar, globalStyle, style } from "@vanilla-extract/css";
import { mix, tint } from "../../shared/tokens/color";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, radius, stroke, space, size, motion } = vars;

const ease = `${motion.duration.fast} ${motion.ease.standard}`;
/** Fixed row height for the 3-row stepped desktop viewport. */
const deckRowHeight = `calc(${size[12]} + ${space[1]})`;
const deckGap = space[0.5];
/** Live horizontal drag offset on mobile card swipe, set imperatively in px. */
export const swipeX = createGlobalVar("deck-swipe-x", { syntax: "<length>", inherits: false, initialValue: "0px" });
/** Current first visible row index on desktop, animated row-by-row. */
export const deckStep = createGlobalVar("deck-step", { syntax: "<number>", inherits: false, initialValue: "0" });

const cornerMask = {
  maskImage: "linear-gradient(#000, #000)",
  WebkitMaskImage: "linear-gradient(#000, #000)",
  maskRepeat: "no-repeat",
  WebkitMaskRepeat: "no-repeat",
  maskSize: "24px 16px",
  WebkitMaskSize: "24px 16px",
} as const;

export const deck = style({
  position: "relative",
  flex: "0 0 auto",
  display: "flex",
  flexDirection: "column",
  margin: `0 ${space[2]}`,
  paddingBottom: space[2],
  borderBottom: `${stroke[1]} solid ${color.border}`,
});

// ── 데스크탑: 3개 표시 행 단위 애니메이션 창 ─────────────────────────

export const viewportClip = style({
  position: "relative",
  overflow: "hidden",
  maxHeight: `calc(3 * ${deckRowHeight} + 2 * ${deckGap})`,
});

export const track = style({
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: deckGap,
  transform: `translateY(calc(-1 * ${deckStep} * (${deckRowHeight} + ${deckGap})))`,
  transition: `transform ${motion.duration.base} ${motion.ease.out}`,
  willChange: "transform",
  "@media": {
    [responsive.reducedMotion]: { transition: "none" },
  },
});

export const item = style({
  position: "relative",
  flex: `0 0 ${deckRowHeight}`,
  height: deckRowHeight,
  display: "flex",
  alignItems: "center",
  gap: space[2],
  padding: `0 ${space[2]}`,
  color: color.textMuted,
  cursor: "pointer",
  userSelect: "none",
  transition: `background ${ease}, color ${ease}`,
  selectors: {
    "&:hover": {
      background: tint(color.text, 5),
      color: color.text,
    },
    "&[data-active]": {
      color: color.text,
      background: `linear-gradient(155deg, ${tint(color.accent, 8)} 0%, ${tint(color.text, 3)} 58%, ${tint(vars.markdown.strong, 6)} 100%)`,
    },
    "&[data-active]::before": {
      content: '""',
      position: "absolute",
      inset: 0,
      border: `${stroke[2]} solid ${tint(color.accent, 45)}`,
      pointerEvents: "none",
      ...cornerMask,
      maskPosition: "top left",
      WebkitMaskPosition: "top left",
    },
    "&[data-active]::after": {
      content: '""',
      position: "absolute",
      inset: 0,
      border: `${stroke[2]} solid ${tint(vars.markdown.strong, 45)}`,
      pointerEvents: "none",
      ...cornerMask,
      maskPosition: "bottom right",
      WebkitMaskPosition: "bottom right",
    },
  },
});

export const itemButton = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  width: "100%",
  height: "100%",
  padding: 0,
  margin: 0,
  background: "transparent",
  border: "none",
  color: "inherit",
  font: "inherit",
  textAlign: "left",
  cursor: "pointer",
  outline: "none",
  minWidth: 0,
  selectors: {
    "&:focus-visible": {
      boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}`,
    },
  },
});

export const glyph = style({
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  color: color.textMuted,
  transition: `color ${ease}`,
  selectors: {
    [`${item}[data-active] &`]: { color: color.accent },
  },
});
globalStyle(`${glyph} > svg.lucide`, {
  width: vars.icon.lg,
  height: vars.icon.lg,
});

export const body = style({
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  justifyContent: "center",
  gap: space[0.5],
});

export const name = style({
  display: "block",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  lineHeight: 1.2,
});

export const sub = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  minWidth: 0,
  fontSize: font.size.xs,
  fontWeight: font.weight.normal,
  color: color.textMuted,
  lineHeight: 1.2,
});

export const subIcon = style({
  display: "inline-grid",
  placeItems: "center",
  flexShrink: 0,
  color: mix(color.accent, 60, color.textMuted),
});
globalStyle(`${subIcon} > svg.lucide`, {
  width: vars.icon.sm,
  height: vars.icon.sm,
});

export const subText = style({
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontFamily: font.family.mono,
});

export const pager = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: `${space[1]} ${space[1]} 0`,
  color: color.textMuted,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
});

export const pagerArrows = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[0.5],
});

export const stepBtn = style({
  display: "grid",
  placeItems: "center",
  width: size[5.5],
  height: size[4.5],
  padding: 0,
  margin: 0,
  border: "none",
  borderRadius: radius.xs,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  outline: "none",
  transition: `background ${ease}, color ${ease}`,
  selectors: {
    "&:hover:enabled": { background: tint(color.text, 7), color: color.text },
    "&:disabled": { opacity: 0.3, cursor: "default" },
    "&:focus-visible": { boxShadow: `inset 0 0 0 ${stroke[1]} ${color.accent}` },
  },
});
globalStyle(`${stepBtn} > svg.lucide`, {
  width: vars.icon.sm,
  height: vars.icon.sm,
});

// ── 모바일: 3장 순환 슬라이드 트랙 + 클릭 시 WheelPicker ────────────

export const mobileWrap = style({
  position: "relative",
  overflow: "clip",
  touchAction: "pan-y",
});

/** Smoothly animates height between 1-row swipe card and 3-row DnD list on mobile. */
export const mobileStage = style({
  position: "relative",
  overflow: "hidden",
  height: `calc(${size[12]} + ${space[2]})`,
  transition: `height ${motion.duration.base} ${motion.ease.out}`,
  selectors: {
    "&[data-reordering]": {
      height: `calc(3 * ${deckRowHeight} + 2 * ${deckGap})`,
    },
  },
  "@media": {
    [responsive.reducedMotion]: { transition: "none" },
  },
});

export const mobileBar = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: space[2],
  paddingTop: space[1.5],
  minHeight: size[5.5],
});

export const reorderToggle = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  height: size[5.5],
  padding: `0 ${space[2]}`,
  margin: 0,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.full,
  background: tint(color.text, 5),
  color: color.textMuted,
  font: "inherit",
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  outline: "none",
  transition: `background ${ease}, color ${ease}, border-color ${ease}`,
  selectors: {
    "&:hover": { background: tint(color.text, 9), color: color.text },
    "&[aria-pressed=true]": {
      background: tint(color.accent, 18),
      borderColor: tint(color.accent, 45),
      color: color.accent,
      fontWeight: font.weight.semibold,
    },
    "&:focus-visible": { boxShadow: `inset 0 0 0 ${stroke[1]} ${color.accent}` },
  },
});
globalStyle(`${reorderToggle} > svg.lucide`, {
  width: vars.icon.sm,
  height: vars.icon.sm,
});

export const mobileTrack = style({
  display: "flex",
  width: "100%",
  transform: `translateX(${swipeX})`,
  transition: `transform ${motion.duration.base} ${motion.ease.out}`,
  selectors: {
    "&[data-multi]": {
      transform: `translateX(calc(-100% + ${swipeX}))`,
    },
    "&[data-instant]": {
      transition: "none",
      willChange: "transform",
    },
  },
  "@media": {
    [responsive.reducedMotion]: { transition: "none" },
  },
});

export const mobileCard = style({
  position: "relative",
  flex: "0 0 100%",
  display: "flex",
  alignItems: "center",
  gap: space[2],
  width: "100%",
  minHeight: `calc(${size[12]} + ${space[2]})`,
  padding: `${space[2]} ${space[2.5]}`,
  margin: 0,
  border: "none",
  borderRadius: 0,
  background: `linear-gradient(155deg, ${tint(color.accent, 9)} 0%, ${tint(color.text, 4)} 58%, ${tint(vars.markdown.strong, 7)} 100%)`,
  color: color.text,
  font: "inherit",
  textAlign: "left",
  cursor: "pointer",
  outline: "none",
  transition: `background ${ease}`,
  selectors: {
    "&::before": {
      content: '""',
      position: "absolute",
      inset: 0,
      border: `${stroke[2]} solid ${tint(color.accent, 48)}`,
      pointerEvents: "none",
      ...cornerMask,
      maskPosition: "top left",
      WebkitMaskPosition: "top left",
    },
    "&::after": {
      content: '""',
      position: "absolute",
      inset: 0,
      border: `${stroke[2]} solid ${tint(vars.markdown.strong, 48)}`,
      pointerEvents: "none",
      ...cornerMask,
      maskPosition: "bottom right",
      WebkitMaskPosition: "bottom right",
    },
    "&:focus-visible": {
      boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}`,
    },
  },
});

export const mobileGlyph = style({
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  color: color.accent,
});
globalStyle(`${mobileGlyph} > svg.lucide`, {
  width: vars.icon.lg,
  height: vars.icon.lg,
});

export const mobileMeta = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-end",
  gap: space[0.5],
  flexShrink: 0,
  color: color.textMuted,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
});

export const mobileHint = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[0.5],
  padding: `0 ${space[1.5]}`,
  height: size[4.5],
  borderRadius: radius.full,
  background: tint(color.text, 7),
  color: color.textMuted,
  fontSize: font.size.xs,
  lineHeight: 1,
});
globalStyle(`${mobileHint} > svg.lucide`, {
  width: vars.icon.sm,
  height: vars.icon.sm,
});

export const dots = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
});

export const dot = style({
  width: size[1.5],
  height: size[1.5],
  borderRadius: radius.full,
  background: tint(color.text, 18),
  transition: `background ${ease}, transform ${ease}`,
  selectors: {
    "&[data-active]": {
      background: color.accent,
      transform: "scale(1.25)",
    },
  },
});

// 끌어 옮기기: 모양은 공용 drag.css 한 벌, 여기는 떠오른 행의 바탕과 외곽선 오프셋만.
globalStyle(`${item}[data-dragging]`, {
  background: color.surface,
  outlineOffset: 0,
});
