import { createGlobalVar, globalStyle, keyframes, style, styleVariants } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { responsive } from "../../shared/tokens/responsive";
import { neutral, vars } from "../../shared/tokens/theme.css";

const { color, font, git, icon, motion, palette, radius, size, space, stroke, zIndex } = vars;
const { compact } = responsive;

const border = `${stroke[1]} solid ${color.border}`;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const slide = `transform ${motion.duration.base} ${motion.ease.out}`;

const shimmer = keyframes({
  "0%": { backgroundPosition: "200% 0" },
  "100%": { backgroundPosition: "-200% 0" },
});
const shimmerGradient = `linear-gradient(90deg, ${tint(color.text, 5)} 25%, ${tint(color.text, 14)} 50%, ${tint(color.text, 5)} 75%)`;

/** Live horizontal drag offset on mobile list <-> diff drawer, set imperatively in px. */
export const pageShift = createGlobalVar("git-page-shift", { syntax: "<length>", inherits: false, initialValue: "0px" });
/** Desktop split ratio for the Staged/Changes list pane, set imperatively in %. */
export const listWidth = createGlobalVar("git-list-width", { syntax: "<percentage>", inherits: false, initialValue: "36%" });

export const stage = style({
  position: "relative",
  flex: "1 1 0",
  minHeight: 0,
  display: "grid",
  gridTemplateColumns: `minmax(220px, ${listWidth}) ${space[4]} minmax(0, 1fr)`,
  overflow: "hidden",
  "@media": {
    [compact]: {
      display: "block",
      overflow: "clip",
    },
  },
});

export const resizeHandle = style({
  position: "relative",
  alignSelf: "stretch",
  width: "100%",
  touchAction: "none",
  userSelect: "none",
  "@media": { [compact]: { display: "none" } },
});
globalStyle(`button.${resizeHandle}${resizeHandle}`, {
  padding: 0,
  border: "none",
  borderRadius: 0,
  background: "transparent",
  cursor: "col-resize",
  outline: "none",
});
globalStyle(`${resizeHandle}::before`, {
  content: '""',
  position: "absolute",
  insetBlock: 0,
  left: "50%",
  width: stroke[2],
  transform: "translateX(-50%)",
  background: "transparent",
  transition: `background ${ease}`,
});
globalStyle(`${resizeHandle}:is(:hover, :focus-visible, [data-resizing])::before`, { background: neutral.muted });

// ── 좌측: Staged / Changes 트리 (또는 선택된 커밋) ──────────────────

export const listPane = style({
  display: "flex",
  flexDirection: "column",
  minWidth: 0,
  minHeight: 0,
  overflowX: "clip",
  overflowY: "auto",
  overscrollBehavior: "contain",
  scrollbarWidth: "none",
  outline: "none",
  background: color.bg,
  "@media": {
    [compact]: {
      position: "absolute",
      inset: 0,
      paddingBottom: `calc(${size[12]} + ${space[6]})`,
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
globalStyle(`${listPane}::-webkit-scrollbar`, { display: "none" });

export const section = style({
  flex: "none",
  borderBottom: border,
  minWidth: 0,
});

export const headRow = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minWidth: 0,
  minHeight: size[9],
  padding: `0 ${space[3]} 0 ${space[2]}`,
  background: color.surfaceLight,
  cursor: "pointer",
  transition: `background ${ease}`,
  selectors: {
    "&:hover": { background: color.hover },
    "&[data-open=yes]": { borderBottom: `${stroke[1]} solid ${tint(color.border, 55)}` },
  },
});

export const head = style({
  flex: "0 1 auto",
  display: "flex",
  gap: space[1.5],
  alignItems: "center",
  minWidth: 0,
  minHeight: size[9],
  padding: `${space[1]} 0`,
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
  flex: "none",
});
globalStyle(`${mark} svg.lucide`, { width: icon.lg, height: icon.lg });
export const markTone = styleVariants({
  staged: { color: color.accent },
  unstaged: { color: palette.gold },
  commit: { color: palette.violet },
});

export const title = style({
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  letterSpacing: "0.01em",
});

export const heading = style({
  flex: 1,
  minWidth: 0,
  display: "grid",
  gap: space[0.5],
});

export const commitView = style({
  display: "flex",
  flexDirection: "column",
  minWidth: 0,
});

export const commitBar = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: space[2],
  minHeight: size[9],
  padding: `0 ${space[3]} 0 ${space[2]}`,
  borderBottom: border,
  background: color.surfaceLight,
});

export const returnBtn = style({});
globalStyle(`button.${returnBtn}${returnBtn}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  height: size[7],
  padding: `0 ${space[2.5]}`,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${returnBtn}${returnBtn}:hover`, { background: color.hover, color: color.text });
globalStyle(`button.${returnBtn}${returnBtn} > svg.lucide`, { width: icon.sm, height: icon.sm });

export const commitSummary = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  padding: `${space[2.5]} ${space[3]}`,
  borderBottom: border,
  background: color.bg,
});

export const commitTitle = style({
  fontSize: font.size.base,
  fontWeight: font.weight.medium,
  color: color.text,
  lineHeight: 1.35,
  overflowWrap: "anywhere",
});

export const sub = style({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: space[1.5],
  minWidth: 0,
  color: color.textMuted,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
});

export const hash = style({
  fontFamily: font.family.mono,
  padding: `0 ${space[1.5]}`,
  borderRadius: radius.sm,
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
  minWidth: size[5.5],
  padding: `0 ${space[1.5]}`,
  borderRadius: radius.full,
  background: tint(color.text, 8),
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  fontVariantNumeric: "tabular-nums",
  textAlign: "center",
  lineHeight: size[4.5],
});

export const chevron = style({
  width: icon.sm,
  height: icon.sm,
  flex: "none",
  color: color.textMuted,
  transform: "rotate(-90deg)",
  transition: `transform ${ease}`,
  selectors: { [`${headRow}[data-open=yes] &`]: { transform: "none" } },
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});

export const meta = style({
  color: color.textMuted,
  fontSize: font.size.xs,
  fontFamily: font.family.mono,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
  flex: "none",
});
export const plus = style({ color: git.added });
export const minus = style({ color: git.removed });

// ── 파일 트리 ──────────────────────────────────────────────────────

export const files = style({
  padding: `${space[1]} ${space[1.5]}`,
});

export const folderGroup = style({
  minWidth: 0,
});

export const treeBranch = style({
  marginLeft: space[2.5],
  paddingLeft: space[2],
  borderLeft: `${stroke[1]} solid ${tint(color.border, 65)}`,
  minWidth: 0,
});

export const folderRow = style({
  display: "flex",
  alignItems: "center",
  minWidth: 0,
  borderRadius: radius.sm,
  paddingRight: space[1],
  transition: `background ${ease}`,
  selectors: {
    "&:hover": { background: color.hover },
    "&[data-selected=yes]": { background: tint(color.text, 7) },
    "&[data-selected=yes]:hover": { background: tint(color.text, 10) },
  },
});

export const folder = style({
  flex: 1,
  display: "flex",
  alignItems: "center",
  gap: space[1.5],
  minWidth: 0,
  minHeight: size[8],
  padding: `${space[0.5]} ${space[1.5]}`,
  border: "none",
  borderRadius: radius.sm,
  background: "transparent",
  color: color.textMuted,
  fontSize: font.size.sm,
  textAlign: "left",
  cursor: "pointer",
  outline: "none",
  selectors: {
    "&:focus-visible": { boxShadow: `inset 0 0 0 ${stroke[1]} ${color.accent}` },
  },
});

export const folderChevron = style({
  width: icon.sm,
  height: icon.sm,
  flex: "none",
  color: color.textMuted,
  transition: `transform ${ease}`,
  selectors: {
    "&[data-open=yes]": { transform: "rotate(90deg)" },
  },
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});

export const folderIcon = style({
  display: "grid",
  placeItems: "center",
  flex: "none",
  color: color.textMuted,
});
globalStyle(`${folderIcon} > svg.lucide`, { width: icon.sm, height: icon.sm });

export const folderName = style({
  flex: 1,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontFamily: font.family.mono,
  color: color.text,
  opacity: 0.85,
});

export const fileRow = style({
  display: "flex",
  alignItems: "center",
  minWidth: 0,
  paddingRight: space[1],
  borderRadius: radius.sm,
  transition: `background ${ease}`,
  selectors: {
    "&:hover": { background: color.hover },
    "&[data-selected=yes]": {
      background: tint(color.accent, 14),
    },
    "&[data-selected=yes]:hover": { background: tint(color.accent, 18) },
  },
});

export const file = style({
  flex: 1,
  display: "flex",
  gap: space[1.5],
  alignItems: "center",
  minWidth: 0,
  minHeight: size[8],
  textAlign: "left",
  background: "transparent",
  border: "none",
  borderRadius: radius.sm,
  color: color.text,
  padding: `${space[0.5]} ${space[1.5]}`,
  cursor: "pointer",
  fontSize: font.size.sm,
  fontWeight: font.weight.normal,
  outline: "none",
  selectors: {
    "&:focus-visible:not([aria-current=true])": { boxShadow: `inset 0 0 0 ${stroke[1]} ${color.accent}` },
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
  transition: `background ${ease}, color ${ease}, border-color ${ease}, opacity ${ease}`,
} as const;
export const move = style({});
globalStyle(`button.${move}${move}`, moveButton);
globalStyle(`button.${move}${move}:enabled:hover`, {
  background: color.surface,
  borderColor: tint(color.text, 24),
  color: color.text,
});
globalStyle(`button.${move}${move}:disabled`, {
  opacity: 0.45,
  cursor: "default",
});

export const headAction = style({});
globalStyle(`button.${headAction}${headAction}`, {
  display: "grid",
  placeItems: "center",
  flex: "none",
  width: size[6.5],
  height: size[6.5],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${headAction}${headAction} > svg.lucide`, { width: icon.sm, height: icon.sm });
globalStyle(`button.${headAction}${headAction}:enabled:hover`, {
  background: tint(color.text, 10),
  color: color.text,
});
globalStyle(`button.${headAction}${headAction}:disabled`, {
  opacity: 0.45,
  cursor: "default",
});

export const rowActions = style({
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  flex: "none",
  transition: `opacity ${ease}`,
  selectors: {
    "&[data-hidden=yes]": {
      opacity: 0,
      pointerEvents: "none",
    },
  },
  "@media": {
    [responsive.finePointer]: { opacity: 0 },
  },
});
globalStyle(
  `${fileRow}:hover ${rowActions}:not([data-hidden=yes]), ${fileRow}[data-selected=yes] ${rowActions}:not([data-hidden=yes]), ${folderRow}:hover ${rowActions}:not([data-hidden=yes]), ${folderRow}[data-selected=yes] ${rowActions}:not([data-hidden=yes]), ${rowActions}:not([data-hidden=yes]):focus-within`,
  { opacity: 1 },
);

export const rowAction = style({});
globalStyle(`button.${rowAction}${rowAction}`, {
  display: "grid",
  placeItems: "center",
  flex: "none",
  width: size[6.5],
  height: size[6.5],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${rowAction}${rowAction} > svg.lucide`, { width: icon.sm, height: icon.sm });
globalStyle(`button.${rowAction}${rowAction}:enabled:hover`, {
  background: tint(color.text, 10),
  color: color.text,
});
globalStyle(`button.${rowAction}${rowAction}:disabled`, {
  opacity: 0.45,
  cursor: "default",
});

export const letter = style({
  fontFamily: font.family.mono,
  fontWeight: font.weight.semibold,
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
  flex: "0 1 auto",
  fontFamily: font.family.mono,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  minWidth: 0,
  selectors: {
    "&[data-dirty=yes]": { color: color.warning },
  },
});

export const skeletonText = style({
  display: "inline-block",
  maxWidth: "100%",
  overflow: "hidden",
  textOverflow: "ellipsis",
  verticalAlign: "bottom",
  borderRadius: radius.full,
  selectors: {
    "&[data-moving=yes]": {
      color: "transparent",
      userSelect: "none",
      backgroundImage: shimmerGradient,
      backgroundSize: "200% 100%",
      animation: `${shimmer} 1.25s linear infinite`,
    },
  },
  "@media": {
    [responsive.reducedMotion]: {
      selectors: { "&[data-moving=yes]": { animation: "none" } },
    },
  },
});

export const note = style({
  color: color.textMuted,
  padding: `${space[2]} ${space[2.5]}`,
  fontSize: font.size.sm,
});

// ── 우측(데스크탑) / 슬라이드 드로어(모바일): 단일 세로 Diff 뷰 ───────

export const diffPane = style({
  display: "flex",
  flexDirection: "column",
  minWidth: 0,
  minHeight: 0,
  overflow: "hidden",
  background: color.bg,
  "@media": {
    [compact]: {
      position: "absolute",
      inset: 0,
      zIndex: zIndex.raised,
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
  minHeight: size[9],
  padding: `0 ${space[3]}`,
  borderBottom: border,
  background: color.surfaceLight,
  "@media": {
    [compact]: {
      padding: `0 ${space[2]}`,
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
  fontSize: font.size.sm,
  color: color.text,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const diffBody = style({
  flex: "1 1 0",
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  overflowX: "clip",
  overflowY: "auto",
  overscrollBehavior: "contain",
  padding: 0,
  "@media": {
    [compact]: {
      scrollbarWidth: "none",
    },
  },
});
globalStyle(`${diffBody} > *`, {
  "@media": {
    [compact]: {
      paddingBottom: `calc(${size[12]} + ${space[6]})`,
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
  fontSize: font.size.sm,
  lineHeight: 1.6,
});
