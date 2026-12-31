import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, git, icon, motion, radius, size, space, stroke } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const panel = style({
  flex: "1 1 auto",
  minHeight: 0,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[1.5],
});

export const controls = style({
  flexShrink: 0,
  marginInline: space[2],
  padding: `${space[1]} ${space[1.5]}`,
  borderRadius: radius.lg,
  background: color.surface,
  display: "flex",
  flexDirection: "column",
  gap: space[1],
});

export const row = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  minWidth: 0,
});

export const toggleChevronBtn = style({});
globalStyle(`button.${toggleChevronBtn}${toggleChevronBtn}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[8],
  height: size[8],
  padding: 0,
  border: "none",
  borderRadius: radius.md,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${toggleChevronBtn}${toggleChevronBtn}:hover`, {
  background: tint(color.text, 8),
  color: color.text,
});
globalStyle(`button.${toggleChevronBtn}${toggleChevronBtn} > svg.lucide`, {
  width: icon.sm,
  height: icon.sm,
  transition: `transform ${ease}`,
});
globalStyle(`button.${toggleChevronBtn}${toggleChevronBtn}[data-open=yes] > svg.lucide`, {
  transform: "rotate(90deg)",
});

export const chevronSpacer = style({
  width: size[8],
  flexShrink: 0,
});

export const inputBox = style({
  flex: 1,
  minWidth: 0,
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  minHeight: size[8],
  padding: `0 ${space[1]} 0 ${space[2.5]}`,
  borderRadius: radius.md,
  background: tint(color.text, 5),
  transition: `background ${ease}`,
  selectors: {
    "&:focus-within": { background: tint(color.text, 8) },
  },
  "@media": { [responsive.touch]: { minHeight: size[9] } },
});

export const input = style({
  flex: 1,
  minWidth: 0,
  height: size[8],
  padding: 0,
  border: "none",
  background: "transparent",
  color: color.text,
  fontSize: font.size.sm,
  fontFamily: font.family.ui,
  outline: "none",
  selectors: {
    "&::placeholder": { color: color.textMuted, opacity: 0.7 },
  },
});

export const optBtn = style({});
globalStyle(`button.${optBtn}${optBtn}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[6.5],
  height: size[6.5],
  padding: 0,
  border: "none",
  borderRadius: radius.sm,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}, opacity ${ease}`,
});
globalStyle(`button.${optBtn}${optBtn}:hover:enabled`, {
  background: tint(color.text, 8),
  color: color.text,
});
globalStyle(`button.${optBtn}${optBtn}[data-active=yes]`, {
  background: tint(color.accent, 18),
  color: color.accent,
});
globalStyle(`button.${optBtn}${optBtn}:disabled`, {
  opacity: 0.35,
  cursor: "default",
});
globalStyle(`button.${optBtn}${optBtn} > svg.lucide`, {
  width: icon.sm,
  height: icon.sm,
});

export const actionBtn = style({});
globalStyle(`button.${actionBtn}${actionBtn}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[8],
  height: size[8],
  padding: 0,
  border: "none",
  borderRadius: radius.md,
  background: tint(color.text, 6),
  color: color.text,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}, opacity ${ease}`,
});
globalStyle(`button.${actionBtn}${actionBtn}:hover:enabled`, {
  background: tint(color.accent, 18),
  color: color.accent,
});
globalStyle(`button.${actionBtn}${actionBtn}:disabled`, {
  opacity: 0.35,
  cursor: "default",
});
globalStyle(`button.${actionBtn}${actionBtn} > svg.lucide`, {
  width: icon.sm,
  height: icon.sm,
});

export const summary = style({
  display: "flex",
  alignItems: "center",
  gap: space[1.5],
  flexShrink: 0,
  minHeight: size[6.5],
  padding: `${space[0.5]} ${space[1.5]} ${space[1]}`,
  fontSize: font.size.sm,
  color: color.textMuted,
  selectors: {
    "&[data-error=yes]": { color: color.danger },
  },
});

export const stopBtn = style({});
globalStyle(`button.${stopBtn}${stopBtn}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[6.5],
  height: size[6.5],
  padding: 0,
  border: "none",
  borderRadius: radius.sm,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${stopBtn}${stopBtn}:hover`, {
  background: tint(color.danger, 18),
  color: color.danger,
});
globalStyle(`button.${stopBtn}${stopBtn} > svg.lucide`, {
  width: icon.sm,
  height: icon.sm,
});

export const doneIcon = style({
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[6.5],
  height: size[6.5],
  color: git.added,
  selectors: {
    "&[data-stopped=yes]": { color: color.textMuted, opacity: 0.7 },
  },
});
globalStyle(`.${doneIcon} > svg.lucide`, {
  width: icon.sm,
  height: icon.sm,
});

export const results = style({
  flex: "1 1 auto",
  minHeight: 0,
  margin: `0 ${space[2]} ${space[3]}`,
  padding: space[1.5],
  borderRadius: radius.lg,
  background: color.surface,
  overflowY: "auto",
  overscrollBehavior: "contain",
  scrollbarWidth: "thin",
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
});

export const fileGroup = style({
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
  contentVisibility: "auto",
  containIntrinsicBlockSize: `auto ${size[7]}`,
});

export const fileHeader = style({
  display: "flex",
  alignItems: "center",
  minWidth: 0,
  borderRadius: radius.md,
  paddingRight: space[1],
  transition: `background ${ease}`,
  selectors: {
    "&:hover": { background: color.hover },
  },
});

export const groupChevronBtn = style({});
globalStyle(`button.${groupChevronBtn}${groupChevronBtn}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[5.5],
  height: size[7],
  padding: 0,
  border: "none",
  borderRadius: radius.sm,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
});
globalStyle(`button.${groupChevronBtn}${groupChevronBtn} > svg.lucide`, {
  width: icon.sm,
  height: icon.sm,
  transition: `transform ${ease}`,
});
globalStyle(`button.${groupChevronBtn}${groupChevronBtn}[data-open=yes] > svg.lucide`, {
  transform: "rotate(90deg)",
});

export const groupChevronSpacer = style({
  width: size[5.5],
  height: size[7],
  flexShrink: 0,
});

export const fileMain = style({
  flex: 1,
  minWidth: 0,
  minHeight: size[7],
  display: "flex",
  alignItems: "center",
  gap: space[1.5],
  padding: `${space[0.5]} ${space[1]}`,
  border: "none",
  borderRadius: radius.md,
  background: "transparent",
  color: color.text,
  fontSize: font.size.sm,
  textAlign: "left",
  cursor: "pointer",
  outline: "none",
  selectors: {
    "&:focus-visible": { boxShadow: `inset 0 0 0 ${stroke[1]} ${color.accent}` },
    "&[data-afloat]": { background: color.surface },
  },
  "@media": { [responsive.touch]: { minHeight: size[9] } },
});

export const fileIcon = style({
  width: icon.lg,
  height: icon.lg,
  flexShrink: 0,
  color: color.textMuted,
});

export const fileName = style({
  flex: "0 1 auto",
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontWeight: font.weight.medium,
});

export const fileDir = style({
  flex: "1 1 0",
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: font.size.xs,
  color: color.textMuted,
});

export const diffMeta = style({
  flex: "none",
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
});
export const diffPlus = style({ color: git.added });
export const diffMinus = style({ color: git.removed });

export const countBadge = style({
  flexShrink: 0,
  minWidth: size[5.5],
  padding: `0 ${space[1.5]}`,
  borderRadius: radius.full,
  background: tint(color.text, 8),
  color: color.textMuted,
  fontSize: font.size.xs,
  fontFamily: font.family.mono,
  fontVariantNumeric: "tabular-nums",
  textAlign: "center",
});

export const fileReplaceBtn = style({});
globalStyle(`button.${fileReplaceBtn}${fileReplaceBtn}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[5.5],
  height: size[5.5],
  marginLeft: space[0.5],
  padding: 0,
  border: "none",
  borderRadius: radius.sm,
  background: "transparent",
  color: color.textMuted,
  opacity: 0.7,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}, opacity ${ease}`,
});
globalStyle(`button.${fileReplaceBtn}${fileReplaceBtn}:hover:enabled`, {
  background: tint(color.accent, 18),
  color: color.accent,
  opacity: 1,
});
globalStyle(`button.${fileReplaceBtn}${fileReplaceBtn}:disabled`, {
  opacity: 0.3,
  cursor: "default",
});
globalStyle(`button.${fileReplaceBtn}${fileReplaceBtn} > svg.lucide`, {
  width: icon.sm,
  height: icon.sm,
});

export const matchList = style({
  marginLeft: space[3],
  paddingLeft: space[2],
  borderLeft: `${stroke[1]} solid ${tint(color.border, 65)}`,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
});

export const matchRow = style({});
globalStyle(`button.${matchRow}${matchRow}`, {
  display: "flex",
  alignItems: "baseline",
  gap: space[2],
  width: "100%",
  minWidth: 0,
  padding: `${space[0.5]} ${space[1.5]}`,
  border: "none",
  borderRadius: radius.sm,
  background: "transparent",
  color: color.text,
  fontSize: font.size.xs,
  textAlign: "left",
  cursor: "pointer",
  transition: `background ${ease}`,
});
globalStyle(`button.${matchRow}${matchRow}:hover`, {
  background: color.hover,
});
globalStyle(`button.${matchRow}${matchRow}:focus-visible`, {
  outline: "none",
  boxShadow: `inset 0 0 0 ${stroke[1]} ${color.accent}`,
});

export const lineNo = style({
  flexShrink: 0,
  minWidth: size[7],
  textAlign: "right",
  fontFamily: font.family.mono,
  fontVariantNumeric: "tabular-nums",
  color: color.textMuted,
  opacity: 0.75,
});

export const snippet = style({
  flex: 1,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontFamily: font.family.mono,
  color: color.textMuted,
});

export const matchMark = style({
  padding: `0 ${space[0.5]}`,
  borderRadius: radius.xs,
  background: tint(color.accent, 22),
  color: color.text,
  fontWeight: font.weight.medium,
  selectors: {
    "&[data-replacing=yes]": {
      background: tint(git.removed, 20),
      textDecoration: "line-through",
      opacity: 0.85,
    },
  },
});

export const replacePreview = style({
  marginLeft: space[0.5],
  padding: `0 ${space[0.5]}`,
  borderRadius: radius.xs,
  background: tint(git.added, 22),
  color: color.text,
  fontWeight: font.weight.medium,
});

export const moreNote = style({
  margin: 0,
  padding: `${space[0.5]} ${space[2]}`,
  fontSize: font.size.xs,
  color: color.textMuted,
});

export const empty = style({
  margin: 0,
  padding: `${space[6]} ${space[3]}`,
  textAlign: "center",
  color: color.textMuted,
  fontSize: font.size.sm,
});

export const loadMoreSentinel = style({
  display: "flex",
  justifyContent: "center",
  padding: `${space[1.5]} 0`,
  flexShrink: 0,
});

export const loadMoreBtn = style({});
globalStyle(`button.${loadMoreBtn}${loadMoreBtn}`, {
  padding: `${space[1]} ${space[2.5]}`,
  border: "none",
  borderRadius: radius.md,
  background: tint(color.text, 6),
  color: color.textMuted,
  fontSize: font.size.xs,
  fontFamily: font.family.ui,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${loadMoreBtn}${loadMoreBtn}:hover`, {
  background: tint(color.text, 10),
  color: color.text,
});
