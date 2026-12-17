import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { syntaxColors } from "../../shared/tokens/syntax";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, git, icon, motion, radius, space, stroke } = vars;

export const diff = style({
  margin: `${space[0.5]} ${space[3]} ${space[2]}`,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.md,
  background: color.bg,
  overflow: "hidden",
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  lineHeight: 1.5,
});
for (const [token, tone] of Object.entries(syntaxColors)) {
  globalStyle(`${diff} [data-syntax="${token}"]`, { color: tone });
}

/** A hunk's header: its line ranges and enclosing section; a click folds the hunk. */
export const hunk = style({});
globalStyle(`button.${hunk}${hunk}`, {
  display: "flex",
  alignItems: "center",
  gap: space[2],
  width: "100%",
  minWidth: 0,
  padding: `${space[1]} ${space[2]}`,
  border: "none",
  borderBlock: `${stroke[1]} solid ${color.border}`,
  borderRadius: 0,
  marginTop: `-${stroke[1]}`,
  background: color.surface,
  color: color.textMuted,
  fontFamily: "inherit",
  fontSize: "inherit",
  fontWeight: font.weight.normal,
  textAlign: "left",
  cursor: "pointer",
});
globalStyle(`button.${hunk}${hunk}:hover`, { background: color.hover, color: color.text });
export const chevron = style({
  width: icon.sm,
  height: icon.sm,
  flex: "none",
  transition: `transform ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: { [`${hunk}[aria-expanded=true] &`]: { transform: "rotate(90deg)" } },
});
export const range = style({ flex: "none", fontVariantNumeric: "tabular-nums" });
export const section = style({
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  color: color.text,
});

const lineTone = {
  '&[data-kind="added"]': { background: git.addedBg },
  '&[data-kind="removed"]': { background: git.removedBg },
  '&[data-kind="blank"]': { background: tint(color.text, 3) },
};

/** Unified: old number, new number, sign, code. */
export const row = style({
  display: "grid",
  gridTemplateColumns: "3.25em 3.25em 1.25em minmax(0,1fr)",
  selectors: lineTone,
});
/** Side by side: the old and the new side, each a number, sign and code. */
export const pair = style({
  display: "grid",
  gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)",
});
export const side = style({
  display: "grid",
  gridTemplateColumns: "3.25em 1.25em minmax(0,1fr)",
  minWidth: 0,
  selectors: {
    ...lineTone,
    "&:first-child": { borderRight: `${stroke[1]} solid ${color.border}` },
  },
});
export const number = style({
  paddingRight: space[1.5],
  textAlign: "right",
  color: color.textMuted,
  opacity: 0.7,
  fontVariantNumeric: "tabular-nums",
  userSelect: "none",
});
export const sign = style({
  textAlign: "center",
  userSelect: "none",
  selectors: {
    [`[data-kind="added"] > &`]: { color: git.added },
    [`[data-kind="removed"] > &`]: { color: git.removed },
  },
});
export const text = style({
  minWidth: 0,
  paddingRight: space[2],
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  color: color.text,
});
export const muted = style({ color: color.textMuted, fontStyle: "italic" });
export const note = style({
  color: color.textMuted,
  padding: `${space[1]} ${space[3]}`,
  fontFamily: font.family.ui,
});
