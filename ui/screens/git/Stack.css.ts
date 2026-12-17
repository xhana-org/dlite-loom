import { globalStyle, style, styleVariants } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";
import { gutter, gutterCompact } from "./Git.css";

const { color, font, git, radius, space, stroke } = vars;

const border = stroke[1] + " solid " + color.border;
export const stack = style({
  display: "flex",
  flexDirection: "column",
  gap: space[1.5],
});

/** A floor of the stack: the gutter shows its floor number, the card its change set. */
export const floor = style({
  display: "grid",
  gridTemplateColumns: gutter,
  "@media": { [responsive.compact]: { gridTemplateColumns: gutterCompact, gap: space[1.5] } },
  gap: space[2],
  alignItems: "start",
});
export const level = style({
  color: color.textMuted,
  textAlign: "right",
  fontVariantNumeric: "tabular-nums",
  // Level with the card head's centre line.
  lineHeight: vars.size[12],
  fontSize: font.size.xs,
});
export const card = style({
  border,
  borderRadius: radius.xl,
  background: color.surface,
  minWidth: 0,
  overflow: "clip",
  transition: `border-color ${vars.motion.duration.fast} ${vars.motion.ease.standard}`,
  selectors: { "&[data-open=yes]": { borderColor: color.line } },
});
/** The head's toggle and, for the working tree and index, its move-all button. */
export const headRow = style({
  display: "flex",
  alignItems: "center",
  minWidth: 0,
  selectors: { "&:hover": { background: color.hover } },
});
export const head = style({});
globalStyle(`button.${head}${head}`, {
  flex: 1,
  display: "flex",
  gap: space[2.5],
  alignItems: "center",
  minWidth: 0,
  minHeight: vars.size[12],
  padding: `${space[2]} ${space[3]} ${space[2]} ${space[2]}`,
  textAlign: "left",
  background: "transparent",
  border: "none",
  borderRadius: 0,
  color: color.text,
  fontWeight: font.weight.normal,
  cursor: "pointer",
});

/** The change set's kind, as a tinted round icon. */
export const mark = style({
  display: "grid",
  placeItems: "center",
  width: vars.size[8],
  height: vars.size[8],
  borderRadius: radius.full,
  flex: "none",
});
globalStyle(`${mark} svg.lucide`, { width: vars.icon.lg, height: vars.icon.lg });
export const markTone = styleVariants({
  staged: { color: color.accent, background: tint(color.accent, 14) },
  unstaged: { color: color.gold, background: tint(color.gold, 14) },
  commit: { color: color.violet, background: tint(color.violet, 12) },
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
export const stat = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  flex: "none",
});
/** How many files the change set holds. */
export const count = style({
  minWidth: vars.size[6.5],
  padding: `0 ${space[2]}`,
  borderRadius: radius.full,
  background: tint(color.text, 7),
  color: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  fontVariantNumeric: "tabular-nums",
  textAlign: "center",
  lineHeight: vars.size[5.5],
});
export const chevron = style({
  width: vars.icon.md,
  height: vars.icon.md,
  flex: "none",
  color: color.textMuted,
  transform: "rotate(-90deg)",
  transition: `transform ${vars.motion.duration.fast} ${vars.motion.ease.standard}`,
  selectors: { [`${head}[aria-expanded=true] &`]: { transform: "none" } },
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
/** A file row and its open patch: the row sticks under the bar while its patch scrolls by. */
export const fileBlock = style({ position: "relative" });
/** A file's row: the button that opens its patch, then its stage/unstage button. */
export const fileRow = style({
  display: "flex",
  alignItems: "center",
  minWidth: 0,
  paddingRight: space[1.5],
  selectors: {
    "&:hover": { background: color.raised },
    // An open file's row stays under the repository bar, so its patch folds from anywhere in it.
    "&[data-open=yes]": {
      position: "sticky",
      top: "var(--git-sticky, 0px)",
      zIndex: vars.zIndex.raised,
      background: color.surface,
      borderBottom: border,
    },
    "&[data-open=yes]:hover": { background: color.raised },
  },
});
export const file = style({});
globalStyle(`button.${file}${file}`, {
  flex: 1,
  display: "flex",
  gap: space[2],
  alignItems: "center",
  minWidth: 0,
  minHeight: vars.size[8],
  textAlign: "left",
  background: "transparent",
  border: "none",
  borderRadius: 0,
  color: color.text,
  padding: `${space[1]} ${space[1.5]} ${space[1]} ${space[3]}`,
  cursor: "pointer",
  fontSize: font.size.xs,
  fontWeight: font.weight.normal,
});

/** Stage/unstage: a small round icon button. */
const moveButton = {
  display: "grid",
  placeItems: "center",
  flex: "none",
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
} as const;
export const move = style({});
globalStyle(`button.${move}${move}`, {
  ...moveButton,
  width: vars.size[8],
  height: vars.size[8],
  marginRight: space[2],
});
export const fileMove = style({});
globalStyle(`button.${fileMove}${fileMove}`, {
  ...moveButton,
  width: vars.size[7],
  height: vars.size[7],
  "@media": {
    // With a mouse the file's button shows only on its row; a finger always sees it.
    [responsive.finePointer]: { opacity: 0 },
  },
});
globalStyle(`${fileRow}:hover button.${fileMove}${fileMove}, button.${fileMove}${fileMove}:focus-visible`, { opacity: 1 });
globalStyle(`button.${move}${move}:hover, button.${fileMove}${fileMove}:hover`, { background: tint(color.text, 10), color: color.text });
globalStyle(`${move} svg.lucide, ${fileMove} svg.lucide`, { width: vars.icon.lg, height: vars.icon.lg });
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
  modified: { color: color.gold },
  renamed: { color: color.violet },
  copied: { color: color.violet },
  type: { color: color.gold },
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
  padding: `${space[1]} ${space[3]}`,
  fontSize: font.size.xs,
});
export const base = style([floor, { alignItems: "center" }]);
globalStyle(`${base} > ${level}`, { lineHeight: "normal" });
export const baseIcon = style({ width: vars.icon.md, height: vars.icon.md, verticalAlign: "middle" });
/** The ground the floors stand on: the base branch, picked in place. */
export const baseCard = style({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: space[2],
  minWidth: 0,
  border: `${stroke[1]} dashed ${color.line}`,
  borderRadius: radius.lg,
  padding: `${space[0.5]} ${space[2]}`,
  color: color.textMuted,
  fontSize: font.size.xs,
});
globalStyle(`${baseCard} select[data-dropdown]`, { color: color.textMuted, minHeight: vars.size[7] });
export const empty = style({ color: color.textMuted, padding: space[3] });
