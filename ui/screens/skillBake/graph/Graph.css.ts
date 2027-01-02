export { grow, muted } from "../workspaceParts.css";
import { style, globalStyle } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";
import { tint } from "../../../shared/tokens/color";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, space, motion, icon, palette, radius, shadow, size, stroke, zIndex } = vars;

// 그래프 캔버스 상단 오버레이 툴바. 모바일에서는 왼쪽 서랍 버튼·중앙 프리셋 이름·오른쪽 액션 아이콘을 놓는다.
export const toolbar = style({
  position: "absolute",
  top: 0,
  left: 0,
  right: 0,
  zIndex: zIndex.above,
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minHeight: `calc(${size[9]} + ${space[2]} * 2)`,
  padding: `${space[2]} ${space[3]}`,
  pointerEvents: "none",
  "@media": {
    [responsive.expanded]: {
      transition: `padding-inline-start ${motion.duration.base} ${motion.ease.out}`,
      selectors: {
        // Make room for the floating sidebar reveal button (size[8] at left space[3]) on the same row.
        "[data-sidebar=collapsed] &": {
          paddingInlineStart: `calc(${space[3]} + ${size[8]} + ${space[2]})`,
        },
      },
    },
    [responsive.medium]: {
      paddingInlineStart: `calc(${size[12]} + ${space[3]} + ${space[2.5]})`,
    },
    [responsive.compact]: {
      padding: `${space[2.5]} ${space[2.5]} 0`,
      minHeight: `calc(${size[12]} + ${space[2.5]})`,
      gap: 0,
    },
  },
});

export const presetTitle = style({
  pointerEvents: "auto",
  minWidth: 0,
  maxWidth: "45%",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  padding: `${space[1]} ${space[2]}`,
  borderRadius: radius.md,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  color: color.text,
  userSelect: "none",
  transition: `background ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&[data-draggable]": { cursor: "grab" },
    "&[data-draggable]:hover": { background: tint(color.surface, 75) },
    "&[data-draggable]:active": { cursor: "grabbing" },
    "&[data-afloat]": {
      transform: "none",
      maxWidth: "none",
      background: color.surface,
      border: `${stroke[1]} solid ${color.border}`,
      boxShadow: shadow.float,
    },
  },
  "@media": {
    [responsive.compact]: {
      position: "absolute",
      left: "50%",
      transform: "translateX(-50%)",
      maxWidth: `calc(100% - 2 * (${size[12]} * 2 + ${space[3]}))`,
      textAlign: "center",
    },
  },
});

export const actions = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  flexShrink: 0,
  pointerEvents: "auto",
  "@media": { [responsive.compact]: { gap: 0 } },
});

export const toolLabel = style({
  "@media": { [responsive.compact]: { display: "none" } },
});

export const addWrap = style({
  position: "relative",
  display: "inline-flex",
});

// 툴바 버튼: 배경·테두리 없는 글자 버튼 — 올리면 글자만 밝아진다.
export const tool = style({});
globalStyle(`${toolbar} button.${tool}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  background: "transparent",
  border: "none",
  borderRadius: radius.sm,
  padding: `${space[1]} ${space[1.5]}`,
  color: color.textMuted,
  fontWeight: font.weight.medium,
  transition: `color ${motion.duration.fast} ${motion.ease.standard}`,
  "@media": {
    [responsive.compact]: { justifyContent: "center", width: size[12], height: size[12], padding: 0, color: color.text },
  },
});
globalStyle(`${toolbar} button.${tool}:hover:enabled, ${toolbar} button.${tool}[aria-pressed=true], ${toolbar} button.${tool}[aria-expanded=true]`, {
  background: "transparent",
  color: color.text,
});
globalStyle(`${toolbar} button.${tool} > svg`, {
  width: icon.sm,
  height: icon.sm,
  flexShrink: 0,
  pointerEvents: "none",
  "@media": { [responsive.compact]: { width: icon.lg, height: icon.lg } },
});
export const brand = style({
  fontSize: font.size.base,
  letterSpacing: "-0.04em",
});
export const canvas = style({
  position: "relative",
  flex: 1,
  minHeight: 0,
  overflow: "hidden",
  scrollbarGutter: "stable",
  backgroundImage: `radial-gradient(${color.border} 1px,transparent 1px)`,
  backgroundSize: "20px 20px",
});
export const svg = style({
  display: "block",
  minWidth: "100%",
  minHeight: "100%",
  touchAction: "none",
  userSelect: "none",
});
export const status = style({
  padding: `${space[2]} ${space[3]}`,
  "@media": { [responsive.compact]: { padding: `0 ${space[3]}` } },
});
// 조작 안내는 마우스·키보드용이라 폰에서는 숨긴다.
export const tips = style({
  "@media": { [responsive.compact]: { display: "none" } },
});
globalStyle(`${status} > [role=status]:not(:empty)`, {
  "@media": { [responsive.compact]: { display: "block", paddingBlock: space[2] } },
});
// 캔버스 우하단의 화면 맞춤 버튼.
export const fit = style({});
globalStyle(`${canvas} > button.${fit}`, {
  position: "absolute",
  right: space[3],
  bottom: space[3],
  zIndex: zIndex.above,
  display: "grid",
  placeItems: "center",
  width: size[9],
  height: size[9],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: color.surface,
  boxShadow: shadow.float,
  color: color.textMuted,
  transition: `color ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`${canvas} > button.${fit}:hover`, { color: color.text });
globalStyle(`${canvas} > button.${fit} > svg`, { width: icon.md, height: icon.md, pointerEvents: "none" });
export const wire = style({
  cursor: "pointer",
  fill: "none",
  color: color.textMuted,
  selectors: {
    "&[data-active=true], &:hover": { color: color.accent },
  },
});
export const draft = style({
  pointerEvents: "none",
  stroke: color.accent,
  strokeWidth: 1,
  strokeDasharray: "5 4",
});

// Drop-target ports: grey outlined rings, the snapped one in the accent colour.
export const ports = style({
  pointerEvents: "none",
  fill: color.surface,
  stroke: color.textMuted,
  strokeWidth: 1.5,
});
globalStyle(ports + " circle[data-snap=true]", {
  fill: color.accent,
  stroke: color.accent,
  strokeWidth: 1,
});

export const area = style({
  pointerEvents: "none",
  fill: `rgb(from ${color.accent} r g b / 0.08)`,
  stroke: color.accent,
  strokeWidth: 1,
  strokeDasharray: "4 3",
});
export const slot = recipe({
  base: {
    pointerEvents: "none",
    fill: tint("currentColor", 14),
    stroke: "currentColor",
    strokeWidth: 1.5,
  },
  variants: {
    tone: {
      accent: { color: color.accent },
      gold: { color: palette.gold },
      violet: { color: palette.violet },
      mint: { color: palette.mint },
      sky: { color: palette.sky },
    },
  },
});
const placingBase = style({
  pointerEvents: "none",
  opacity: 0.78,
});
export const placing = recipe({
  base: placingBase,
  variants: {
    tone: {
      accent: { color: color.accent },
      gold: { color: palette.gold },
      violet: { color: palette.violet },
      mint: { color: palette.mint },
      sky: { color: palette.sky },
    },
  },
});
globalStyle(`${placingBase} > rect[data-frame]`, { fill: color.surface, stroke: "currentColor", strokeWidth: 1.5 });
globalStyle(`${placingBase} > rect[data-bar]`, { fill: "currentColor", stroke: "none" });
globalStyle(`${placingBase} > svg`, { fill: "none", stroke: "currentColor" });
globalStyle(`${placingBase} > text`, { fill: color.text, fontSize: font.size.sm, fontWeight: font.weight.semibold });
// Hidden and click-through until their arrow is hovered or selected.
export const handles = style({
  color: color.accent,
  cursor: "grab",
  opacity: 0,
  pointerEvents: "none",
  transition: `opacity ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: { "&[data-active=true]": { opacity: 1, pointerEvents: "auto" } },
});
export const handleHit = style({ fill: "transparent", stroke: "none" });
export const handle = style({
  fill: color.surface,
  stroke: "currentColor",
  strokeWidth: 2,
  pointerEvents: "none",
});
