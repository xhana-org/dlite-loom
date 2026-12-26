import { createGlobalVar, globalStyle, style, styleVariants } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, git, icon, motion, palette, radius, size, space, stroke, zIndex } = vars;
const { compact } = responsive;

const border = `${stroke[1]} solid ${color.border}`;
const slide = `transform ${motion.duration.base} ${motion.ease.out}`;

/** Live horizontal drag offset on mobile list <-> diff drawer, set imperatively in px. */
export const pageShift = createGlobalVar("git-page-shift", { syntax: "<length>", inherits: false, initialValue: "0px" });

export const stage = style({
  position: "relative",
  flex: "1 1 0",
  minHeight: 0,
  display: "grid",
  gridTemplateColumns: "minmax(260px, 38%) minmax(0, 1fr)",
  gap: space[3],
  overflow: "hidden",
  paddingBottom: space[4],
  "@media": {
    [compact]: {
      display: "block",
      overflow: "clip",
      paddingBottom: 0,
    },
  },
});

// ── 좌측: 변경 세트 / 파일 목록 ────────────────────────────────────

export const listPane = style({
  display: "flex",
  flexDirection: "column",
  gap: space[1.5],
  minWidth: 0,
  minHeight: 0,
  overflowX: "clip",
  overflowY: "auto",
  overscrollBehavior: "contain",
  paddingRight: space[0.5],
  "@media": {
    [compact]: {
      position: "absolute",
      inset: 0,
      paddingRight: 0,
      paddingBottom: space[5],
      scrollbarWidth: "none",
      transition: slide,
      selectors: {
        [`${stage}[data-diff-open] > &`]: { transform: "translateX(-100%)" },
        [`${stage} > &[data-sliding=horizontal]`]: {
          transform: `translateX(${pageShift})`,
          transition: "none",
          willChange: "transform",
        },
      },
    },
    [responsive.reducedMotion]: { transition: "none" },
  },
});
globalStyle(`${listPane}::-webkit-scrollbar`, {
  "@media": { [compact]: { display: "none" } },
});

export const card = style({
  flex: "none",
  border,
  borderRadius: radius.xl,
  background: color.surface,
  minWidth: 0,
  overflow: "clip",
});

export const headRow = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minWidth: 0,
  paddingRight: space[3],
  cursor: "pointer",
  selectors: { "&:hover": { background: color.hover } },
});

export const head = style({
  flex: "0 1 auto",
  display: "flex",
  gap: space[2.5],
  alignItems: "center",
  minWidth: 0,
  minHeight: size[12],
  padding: `${space[2]} 0 ${space[2]} ${space[2]}`,
  textAlign: "left",
  background: "transparent",
  border: "none",
  borderRadius: 0,
  color: color.text,
  fontWeight: font.weight.normal,
  cursor: "pointer",
  outline: "none",
  selectors: {
    "&:focus-visible": { boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}` },
  },
});

export const mark = style({
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  borderRadius: radius.full,
  flex: "none",
});
globalStyle(`${mark} svg.lucide`, { width: icon.lg, height: icon.lg });
export const markTone = styleVariants({
  staged: { color: color.accent, background: tint(color.accent, 14) },
  unstaged: { color: palette.gold, background: tint(palette.gold, 14) },
  commit: { color: palette.violet, background: tint(palette.violet, 12) },
});

export const heading = style({
  flex: 1,
  minWidth: 0,
  display: "grid",
  gap: space[0.5],
});
export const title = style({
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
});
export const sub = style({
  display: "flex",
  alignItems: "center",
  gap: space[1.5],
  minWidth: 0,
  overflow: "hidden",
  whiteSpace: "nowrap",
  color: color.textMuted,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
});
export const hash = style({
  fontFamily: font.family.mono,
  padding: `0 ${space[1.5]}`,
  borderRadius: radius.full,
  background: tint(color.text, 7),
  color: color.text,
  flex: "none",
});
export const spacer = style({ flex: 1, minWidth: 0 });
export const stat = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  flex: "none",
});
export const count = style({
  minWidth: size[6.5],
  padding: `0 ${space[2]}`,
  borderRadius: radius.full,
  background: tint(color.text, 7),
  color: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  fontVariantNumeric: "tabular-nums",
  textAlign: "center",
  lineHeight: size[5.5],
});
export const chevron = style({
  width: icon.md,
  height: icon.md,
  flex: "none",
  color: color.textMuted,
  transform: "rotate(-90deg)",
  transition: `transform ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: { [`${headRow}[data-open=yes] &`]: { transform: "none" } },
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});
export const meta = style({
  color: color.textMuted,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
});
export const plus = style({ color: git.added });
export const minus = style({ color: git.removed });
export const problem = style({ color: color.danger });

export const files = style({ borderTop: border, padding: `${space[1]} 0` });
export const fileRow = style({
  display: "flex",
  alignItems: "center",
  minWidth: 0,
  paddingRight: space[1.5],
  borderLeft: `${stroke[2]} solid transparent`,
  transition: `background ${motion.duration.fast} ${motion.ease.standard}, border-color ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&:hover": { background: color.hover },
    "&[data-selected=yes]": {
      background: tint(color.accent, 10),
      borderLeftColor: color.accent,
    },
    "&[data-selected=yes]:hover": { background: tint(color.accent, 14) },
  },
});

export const file = style({
  flex: 1,
  display: "flex",
  gap: space[2],
  alignItems: "center",
  minWidth: 0,
  minHeight: size[8],
  textAlign: "left",
  background: "transparent",
  border: "none",
  borderRadius: 0,
  color: color.text,
  padding: `${space[1]} ${space[1.5]} ${space[1]} ${space[2.5]}`,
  cursor: "pointer",
  fontSize: font.size.xs,
  fontWeight: font.weight.normal,
  outline: "none",
  selectors: {
    "&:focus-visible": { boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}` },
  },
});

const moveButton = {
  flex: "none",
  height: size[6.5],
  padding: `0 ${space[2.5]}`,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  whiteSpace: "nowrap",
  cursor: "pointer",
} as const;
export const move = style({});
globalStyle(`button.${move}${move}`, moveButton);
export const fileMove = style({});
globalStyle(`button.${fileMove}${fileMove}`, {
  ...moveButton,
  "@media": {
    [responsive.finePointer]: { opacity: 0 },
  },
});
globalStyle(`${fileRow}:hover button.${fileMove}${fileMove}, ${fileRow}[data-selected=yes] button.${fileMove}${fileMove}, button.${fileMove}${fileMove}:focus-visible`, { opacity: 1 });
globalStyle(`button.${move}${move}:hover, button.${fileMove}${fileMove}:hover`, {
  background: color.hover,
  borderColor: color.border,
  color: color.text,
});

export const letter = style({
  fontFamily: font.family.mono,
  width: "1.2em",
  textAlign: "center",
  flex: "none",
});
export const letterTone = styleVariants({
  added: { color: git.added },
  untracked: { color: git.added },
  deleted: { color: git.removed },
  unmerged: { color: color.danger },
  modified: { color: palette.gold },
  renamed: { color: palette.violet },
  copied: { color: palette.violet },
  type: { color: palette.gold },
});
export const filePath = style({
  flex: 1,
  fontFamily: font.family.mono,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  minWidth: 0,
});
export const note = style({
  color: color.textMuted,
  padding: `${space[2]} ${space[3]}`,
  fontSize: font.size.xs,
});
export const base = style({ flex: "none" });
export const baseCard = style({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: space[2],
  minWidth: 0,
  border: `${stroke[1]} dashed ${color.border}`,
  borderRadius: radius.lg,
  padding: `${space[0.5]} ${space[2]}`,
  color: color.textMuted,
  fontSize: font.size.xs,
});
globalStyle(`${baseCard} :is(select, button)[data-dropdown]`, {
  color: color.textMuted,
  minHeight: size[7],
  fontSize: font.size.xs,
});
export const empty = style({ color: color.textMuted, padding: space[3] });

// ── 우측(데스크탑) / 슬라이드 드로어(모바일): 단일 세로 Diff 뷰 ───────

export const diffPane = style({
  display: "flex",
  flexDirection: "column",
  minWidth: 0,
  minHeight: 0,
  overflow: "hidden",
  border,
  borderRadius: radius.xl,
  background: color.surface,
  "@media": {
    [compact]: {
      position: "absolute",
      inset: 0,
      zIndex: zIndex.raised,
      border: "none",
      borderRadius: 0,
      background: color.bg,
      visibility: "hidden",
      transform: "translateX(100%)",
      transition: `${slide}, visibility ${motion.duration.base}`,
      selectors: {
        [`${stage}[data-diff-open] > &`]: {
          transform: "none",
          visibility: "visible",
        },
        [`${stage} > &[data-sliding=horizontal]`]: {
          visibility: "visible",
          transform: `translateX(calc(100% + ${pageShift}))`,
          transition: "none",
          willChange: "transform",
        },
      },
    },
    [responsive.reducedMotion]: { transition: "none" },
  },
});

export const diffHead = style({
  flex: "none",
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minWidth: 0,
  minHeight: size[10],
  padding: `${space[1.5]} ${space[3]}`,
  borderBottom: border,
  background: color.surface,
  "@media": {
    [compact]: {
      padding: `${space[1.5]} ${space[2]}`,
      borderRadius: radius.lg,
      border,
      marginBottom: space[2],
    },
  },
});

export const backBtn = style({});
globalStyle(`button.${backBtn}${backBtn}`, {
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  flex: "none",
});
globalStyle(`button.${backBtn}${backBtn}:hover`, { background: color.hover, color: color.text });
globalStyle(`button.${backBtn}${backBtn} > svg.lucide`, { width: icon.lg, height: icon.lg });

export const diffTitle = style({
  flex: 1,
  minWidth: 0,
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  color: color.text,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const diffBody = style({
  flex: "1 1 0",
  minHeight: 0,
  overflowX: "clip",
  overflowY: "auto",
  overscrollBehavior: "contain",
  padding: space[2.5],
  "@media": {
    [compact]: {
      padding: `0 0 ${space[5]}`,
      scrollbarWidth: "none",
    },
  },
});
globalStyle(`${diffBody}::-webkit-scrollbar`, {
  "@media": { [compact]: { display: "none" } },
});

export const diffEmpty = style({
  flex: 1,
  display: "grid",
  placeItems: "center",
  padding: space[5],
  textAlign: "center",
  color: color.textMuted,
  fontSize: font.size.xs,
  lineHeight: 1.6,
});
