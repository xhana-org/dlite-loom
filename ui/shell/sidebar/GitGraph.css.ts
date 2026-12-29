import { keyframes, style } from "@vanilla-extract/css";
import { mix, tint } from "../../shared/tokens/color";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, palette, radius, stroke, space, size, motion } = vars;

const bloomNode = keyframes({
  "0%": { opacity: 0, transform: "scale(0.2)" },
  "65%": { opacity: 1, transform: "scale(1.22)" },
  "100%": { opacity: 1, transform: "scale(1)" },
});

/** Labels are all there from the start, pulled left; the growing graph nudges each into place. */
const nudgeLabel = keyframes({
  from: { transform: `translateX(calc(${space[2]} * -1))` },
  to: { transform: "translateX(0)" },
});

const pulseCrown = keyframes({
  "0%, 100%": { opacity: 0.28, transform: "scale(1)" },
  "50%": { opacity: 0.65, transform: "scale(1.45)" },
});

const breatheRemote = keyframes({
  "0%, 100%": { opacity: 0.25, transform: "scale(0.95)" },
  "50%": { opacity: 0.85, transform: "scale(1.38)" },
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
export const headingIcon = style({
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
  padding: `${space[1]} ${space[1]} calc(${size[8]} + ${space[6]})`,
});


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
  paddingBlock: space[3.5],
  gridTemplateColumns: "auto minmax(0, 1fr)",
  alignItems: "stretch",
  columnGap: space[1.5],
});

export const graph = style({ position: "relative" });

export const svg = style({
  display: "block",
  overflow: "visible",
  height: "100%",
  contain: "size",
  flexShrink: 0,
});

// ── SVG 줄기 / 가지 / 노드 애니메이션 ───────────────────────────────

export const trunkPath = style({
  fill: "none",
  stroke: color.accent,
  strokeWidth: 2.25,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  transition: `stroke ${motion.duration.base} ${motion.ease.standard}`,
  selectors: {
    "&[data-remote=yes]": { stroke: palette.violet },
  },
});

export const trunkGlow = style({
  fill: "none",
  stroke: tint(color.accent, 28),
  strokeWidth: 6,
  strokeLinecap: "round",
  transition: `stroke ${motion.duration.base} ${motion.ease.standard}`,
  selectors: {
    "&[data-remote=yes]": { stroke: tint(palette.violet, 28) },
  },
});

export const workStem = style({
  fill: "none",
  stroke: color.warning,
  strokeWidth: 1.75,
  strokeLinecap: "round",
  strokeDasharray: "3 3",
  opacity: 0.85,
});

export const branchPath = style({
  fill: "none",
  strokeWidth: 1.75,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  transition: `stroke ${motion.duration.base} ${motion.ease.standard}`,
  selectors: {
    "&[data-tone='0']": { stroke: palette.sky },
    "&[data-tone='1']": { stroke: palette.mint },
    "&[data-tone='2']": { stroke: palette.gold },
    "&[data-remote=yes]": { stroke: palette.violet },
  },
});

export const nodeGroup = style({
  position: "absolute",
  left: "var(--node-x)",
  top: `calc((var(--node-row) + 0.5) * ${size[9]})`,
  translate: "-50% -50%",
  display: "grid",
  placeItems: "center",
  pointerEvents: "none",
  animation: `${bloomNode} 320ms ${motion.ease.out} backwards`,
  animationDelay: "var(--grow-delay, 120ms)",
  selectors: {
    "&:not([data-intro])": { animation: "none" },
  },
  "@media": {
    [responsive.reducedMotion]: { animation: "none" },
  },
});

export const nodeHalo = style({
  gridArea: "1 / 1",
  width: size[3.5],
  aspectRatio: "1",
  borderRadius: radius.full,
  background: tint(color.accent, 25),
  animation: `${pulseCrown} 2.4s ${motion.ease.inOut} infinite`,
  selectors: {
    "&[data-kind=staged]": { background: tint(vars.git.added, 25) },
  },
  "@media": {
    [responsive.reducedMotion]: { animation: "none" },
  },
});

export const nodeDot = style({
  gridArea: "1 / 1",
  position: "relative",
  boxSizing: "content-box",
  width: size[1.5],
  aspectRatio: "1",
  borderRadius: radius.full,
  background: color.accent,
  border: `${stroke[2]} solid ${color.bg}`,
  transition: `background-color ${motion.duration.base} ${motion.ease.standard}`,
  selectors: {
    "&[data-kind=staged]": { background: vars.git.added },
    "&[data-kind=unstaged]": { background: color.bg, borderColor: color.warning },
    "&[data-kind=head]": { width: size[2] },
    "&[data-tone='0']": { background: palette.sky },
    "&[data-tone='1']": { background: palette.mint },
    "&[data-tone='2']": { background: palette.gold },
    "&[data-remote=yes]": { background: palette.violet },
  },
});

/** A remote branch's tip: a compact breathing dark neon ring over the commit's dot. */
export const remote = style({
  position: "absolute",
  left: "var(--node-x)",
  top: `calc((var(--node-row) + 0.5) * ${size[9]})`,
  translate: "-50% -50%",
  width: size[3.5],
  aspectRatio: "1",
  borderRadius: radius.full,
  background: mix(palette.violet, 12, color.bg),
  border: `${stroke[1]} solid ${tint(palette.violet, 55)}`,
  boxShadow: `0 0 0 ${stroke[2]} ${color.bg}, 0 0 ${space[1.5]} ${tint(palette.violet, 22)}`,
  animation: `${bloomNode} 320ms ${motion.ease.out} backwards`,
  animationDelay: "var(--grow-delay, 120ms)",
  selectors: {
    "&::before": {
      content: '""',
      position: "absolute",
      inset: 0,
      borderRadius: radius.full,
      background: tint(palette.violet, 22),
      boxShadow: `0 0 ${space[2.5]} ${tint(palette.violet, 45)}`,
      pointerEvents: "none",
      animation: `${breatheRemote} 2.6s ${motion.ease.inOut} infinite`,
    },
    "&[data-upstream=yes]": {
      background: mix(palette.violet, 18, color.bg),
      border: `${stroke[1]} solid ${palette.violet}`,
      boxShadow: `0 0 0 ${stroke[2]} ${color.bg}, 0 0 ${space[2.5]} ${tint(palette.violet, 45)}, inset 0 0 ${space[1.5]} ${tint(palette.violet, 28)}`,
    },
    "&[data-upstream=yes]::before": {
      background: tint(palette.violet, 32),
      boxShadow: `0 0 ${space[3]} ${tint(palette.violet, 65)}`,
    },
    "&:not([data-intro])": { animation: "none" },
  },
  "@media": {
    [responsive.reducedMotion]: {
      animation: "none",
      selectors: {
        "&::before": { animation: "none" },
      },
    },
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
  height: size[9],
  paddingInline: space[1.5],
  borderRadius: radius.sm,
  cursor: "pointer",
  outline: "none",
  animation: `${nudgeLabel} 550ms ${motion.ease.out} backwards`,
  animationDelay: "var(--grow-delay, 120ms)",
  transition: `background ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&:not([data-intro])": { animation: "none" },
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
  transition: `color ${motion.duration.base} ${motion.ease.standard}`,
  selectors: {
    "&[data-kind=staged]": { color: vars.git.added },
    "&[data-kind=unstaged]": { color: color.warning },
    "&[data-tone='0']": { color: palette.sky },
    "&[data-tone='1']": { color: palette.mint },
    "&[data-tone='2']": { color: palette.gold },
    "&[data-remote=yes]": { color: palette.violet },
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
});

export const sideTag = style({
  flex: "0 1 auto",
  minWidth: 0,
  maxWidth: "40%",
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
    "&[data-tone='1']": { background: tint(palette.mint, 16), color: palette.mint },
    "&[data-tone='2']": { background: tint(palette.gold, 16), color: palette.gold },
  },
});

export const rowBottom = style({
  display: "flex",
  alignItems: "center",
  gap: space[1.5],
  minWidth: 0,
});

export const subMeta = style({
  flex: "0 1 auto",
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: "0.85em",
  color: color.textMuted,
  lineHeight: 1.2,
});

export const remoteTag = style({
  flex: "0 10 auto",
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  padding: `0 ${space[1]}`,
  borderRadius: radius.xs,
  fontSize: "0.8em",
  fontFamily: font.family.mono,
  lineHeight: 1.4,
  background: tint(palette.violet, 10),
  color: tint(palette.violet, 75),
  selectors: {
    "&[data-upstream=yes]": {
      background: tint(palette.violet, 16),
      color: palette.violet,
    },
  },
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
