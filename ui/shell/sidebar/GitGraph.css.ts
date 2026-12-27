import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { mix, tint } from "../../shared/tokens/color";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, palette, radius, stroke, space, size, motion } = vars;

const growStem = keyframes({
  from: { strokeDashoffset: 1 },
  to: { strokeDashoffset: 0 },
});

const bloomNode = keyframes({
  "0%": { opacity: 0, transform: "scale(0.2)" },
  "65%": { opacity: 1, transform: "scale(1.22)" },
  "100%": { opacity: 1, transform: "scale(1)" },
});

const revealLabel = keyframes({
  from: { opacity: 0, transform: `translateY(${space[1.5]})` },
  to: { opacity: 1, transform: "translateY(0)" },
});

const pulseCrown = keyframes({
  "0%, 100%": { opacity: 0.28, transform: "scale(1)" },
  "50%": { opacity: 0.65, transform: "scale(1.45)" },
});

export const panel = style({
  display: "flex",
  flexDirection: "column",
  flex: "1 1 0",
  minHeight: 0,
  margin: `${space[2]} ${space[2]} 0`,
  overflow: "hidden",
});

export const header = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: space[1.5],
  flex: "0 0 auto",
  padding: `0 ${space[1]} ${space[1.5]}`,
});

export const heading = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  letterSpacing: "0.03em",
  textTransform: "uppercase",
});
globalStyle(`${heading} > svg.lucide`, {
  width: vars.icon.sm,
  height: vars.icon.sm,
  color: color.accent,
});

export const branchPill = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  maxWidth: "60%",
  padding: `0 ${space[1.5]}`,
  height: size[4.5],
  borderRadius: radius.full,
  background: tint(color.accent, 14),
  border: `${stroke[1]} solid ${tint(color.accent, 34)}`,
  color: color.accent,
  fontSize: font.size.xs,
  fontFamily: font.family.mono,
  fontWeight: font.weight.medium,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const scroll = style({
  flex: "1 1 0",
  minHeight: 0,
  overflowY: "auto",
  overscrollBehavior: "contain",
  scrollbarWidth: "none",
  padding: `${space[1]} ${space[1]} ${space[3]}`,
});
globalStyle(`${scroll}::-webkit-scrollbar`, { display: "none" });

export const empty = style({
  display: "grid",
  placeItems: "center",
  height: "100%",
  padding: space[4],
  textAlign: "center",
  color: color.textMuted,
  fontSize: font.size.xs,
  lineHeight: 1.5,
});

export const stage = style({
  position: "relative",
  display: "grid",
  gridTemplateColumns: "auto minmax(0, 1fr)",
  alignItems: "stretch",
  columnGap: space[1.5],
});

export const svg = style({
  display: "block",
  overflow: "visible",
  flexShrink: 0,
});

// ── SVG 줄기 / 가지 / 노드 애니메이션 ───────────────────────────────

export const trunkPath = style({
  fill: "none",
  stroke: color.accent,
  strokeWidth: 2.25,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  strokeDasharray: 1,
  strokeDashoffset: 0,
  animation: `${growStem} 620ms ${motion.ease.out} backwards`,
  "@media": {
    [responsive.reducedMotion]: { animation: "none" },
  },
});

export const trunkGlow = style({
  fill: "none",
  stroke: tint(color.accent, 28),
  strokeWidth: 6,
  strokeLinecap: "round",
  strokeDasharray: 1,
  strokeDashoffset: 0,
  animation: `${growStem} 620ms ${motion.ease.out} backwards`,
  "@media": {
    [responsive.reducedMotion]: { animation: "none" },
  },
});

export const workStem = style({
  fill: "none",
  stroke: color.warning,
  strokeWidth: 1.75,
  strokeLinecap: "round",
  strokeDasharray: "3 3",
  opacity: 0.85,
  animation: `${revealLabel} ${motion.duration.base} ${motion.ease.out} backwards`,
  animationDelay: "520ms",
  "@media": {
    [responsive.reducedMotion]: { animation: "none" },
  },
});

export const branchPath = style({
  fill: "none",
  strokeWidth: 1.75,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  strokeDasharray: 1,
  strokeDashoffset: 0,
  animation: `${growStem} 460ms ${motion.ease.out} backwards`,
  animationDelay: "var(--grow-delay, 220ms)",
  selectors: {
    "&[data-tone='0']": { stroke: palette.sky },
    "&[data-tone='1']": { stroke: palette.violet },
    "&[data-tone='2']": { stroke: palette.mint },
    "&[data-tone='3']": { stroke: palette.gold },
  },
  "@media": {
    [responsive.reducedMotion]: { animation: "none" },
  },
});

export const nodeGroup = style({
  transformBox: "fill-box",
  transformOrigin: "center",
  animation: `${bloomNode} 320ms ${motion.ease.out} backwards`,
  animationDelay: "var(--grow-delay, 120ms)",
  "@media": {
    [responsive.reducedMotion]: { animation: "none" },
  },
});

export const nodeHalo = style({
  fill: tint(color.accent, 25),
  transformBox: "fill-box",
  transformOrigin: "center",
  animation: `${pulseCrown} 2.4s ${motion.ease.inOut} infinite`,
  "@media": {
    [responsive.reducedMotion]: { animation: "none" },
  },
});

export const nodeDot = style({
  fill: color.accent,
  stroke: color.bg,
  strokeWidth: 2,
  selectors: {
    "&[data-kind=root]": { fill: mix(color.accent, 55, color.textMuted) },
    "&[data-kind=staged]": { fill: vars.git.added },
    "&[data-kind=unstaged]": { fill: color.bg, stroke: color.warning, strokeWidth: 2.2 },
    "&[data-kind=head]": { fill: color.accent, stroke: color.bg, strokeWidth: 2 },
    "&[data-tone='0']": { fill: palette.sky },
    "&[data-tone='1']": { fill: palette.violet },
    "&[data-tone='2']": { fill: palette.mint },
    "&[data-tone='3']": { fill: palette.gold },
  },
});

// ── 우측 커밋/가지 라벨 목록 ────────────────────────────────────────

export const rows = style({
  display: "flex",
  flexDirection: "column",
  minWidth: 0,
});

export const row = style({
  display: "flex",
  flexDirection: "column",
  justifyContent: "center",
  minWidth: 0,
  height: "var(--row-h, 34px)",
  paddingInline: space[1.5],
  borderRadius: radius.sm,
  cursor: "pointer",
  outline: "none",
  animation: `${revealLabel} 280ms ${motion.ease.out} backwards`,
  animationDelay: "var(--grow-delay, 120ms)",
  transition: `background ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&:hover": { background: tint(color.text, 5) },
    "&[data-selected=yes]": { background: tint(color.accent, 14) },
    "&[data-selected=yes]:hover": { background: tint(color.accent, 18) },
    "&[data-root=yes]": { cursor: "default" },
    "&:focus-visible": { boxShadow: `inset 0 0 0 ${stroke[1]} ${color.accent}` },
  },
  "@media": {
    [responsive.reducedMotion]: { animation: "none" },
  },
});

export const rowTop = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  minWidth: 0,
});

export const hash = style({
  flexShrink: 0,
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  color: color.accent,
  opacity: 0.85,
  selectors: {
    "&[data-kind=staged]": { color: vars.git.added },
    "&[data-kind=unstaged]": { color: color.warning },
    "&[data-kind=root]": { color: color.textMuted },
  },
});

export const subject = style({
  flex: 1,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: font.size.xs,
  color: color.text,
  selectors: {
    "&[data-kind=root]": { color: color.textMuted, fontFamily: font.family.mono },
  },
});

export const sideTag = style({
  flexShrink: 0,
  maxWidth: "7em",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  padding: `0 ${space[1]}`,
  borderRadius: radius.xs,
  fontSize: "0.85em",
  fontFamily: font.family.mono,
  lineHeight: 1.5,
  selectors: {
    "&[data-tone='0']": { background: tint(palette.sky, 16), color: palette.sky },
    "&[data-tone='1']": { background: tint(palette.violet, 16), color: palette.violet },
    "&[data-tone='2']": { background: tint(palette.mint, 16), color: palette.mint },
    "&[data-tone='3']": { background: tint(palette.gold, 16), color: palette.gold },
  },
});

export const subMeta = style({
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: "0.85em",
  color: color.textMuted,
  lineHeight: 1.2,
});

export const moreRow = style({
  display: "flex",
  justifyContent: "center",
  padding: `${space[1.5]} ${space[1]} ${space[2]}`,
  color: color.textMuted,
  fontSize: "0.85em",
});

export const moreBtn = style({
  padding: `${space[1]} ${space[2.5]}`,
  margin: 0,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.full,
  background: tint(color.text, 5),
  color: color.textMuted,
  font: "inherit",
  fontSize: "inherit",
  cursor: "pointer",
  outline: "none",
  transition: `background ${motion.duration.fast} ${motion.ease.standard}, color ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&:hover:enabled": { background: tint(color.text, 9), color: color.text },
    "&:disabled": { opacity: 0.5, cursor: "default" },
  },
});
