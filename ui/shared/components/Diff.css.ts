import { createGlobalVar, globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { responsive } from "../tokens/responsive";
import { syntaxKindColors } from "../tokens/syntax";
import { vars } from "../tokens/theme.css";

const { color, font, git, icon, motion, space, stroke } = vars;
const { compact } = responsive;
const slide = `transform ${motion.duration.base} ${motion.ease.out}`;

/** Live horizontal drag offset for the mobile right-side line-number gutter, set imperatively in px. */
export const numsShift = createGlobalVar("diff-nums-shift", { syntax: "<length>", inherits: true, initialValue: "0px" });

export const diff = style({
  position: "relative",
  flex: "1 0 auto",
  background: color.bg,
  overflow: "hidden",
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  lineHeight: 1.55,
});
for (const [kind, tone] of Object.entries(syntaxKindColors)) {
  globalStyle(`${diff} [data-syntax="${kind}"]`, { color: tone });
}

/** A hunk's header: its line ranges and enclosing section; a click folds the hunk. */
export const hunk = style({});
globalStyle(`button.${hunk}${hunk}`, {
  display: "flex",
  alignItems: "center",
  gap: space[2],
  width: "100%",
  minWidth: 0,
  padding: `${space[1.5]} ${space[2.5]}`,
  border: "none",
  borderBlock: `${stroke[1]} solid ${tint(color.border, 55)}`,
  borderRadius: 0,
  marginTop: `-${stroke[1]}`,
  background: color.surfaceLight,
  color: color.textMuted,
  fontFamily: "inherit",
  fontSize: font.size.xs,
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

/** Unified vertical row: old number, new number, sign, code (mobile hides leading numbers until swiped in from right). */
export const row = style({
  position: "relative",
  display: "grid",
  gridTemplateColumns: "3.25em 3.25em 1.25em minmax(0,1fr)",
  selectors: {
    '&[data-kind="added"]': { background: git.addedBg },
    '&[data-kind="removed"]': { background: git.removedBg },
    "&[data-editable]": { cursor: "text" },
    "&[data-editing]": { boxShadow: `inset ${stroke[2]} 0 0 ${color.accent}` },
  },
  "@media": {
    [compact]: {
      gridTemplateColumns: "1.25em minmax(0,1fr)",
    },
  },
});

/** Desktop: transparent grid wrapper (`display: contents`). Mobile: right-side swipe-in drawer per row. */
export const gutter = style({
  display: "contents",
  "@media": {
    [compact]: {
      position: "absolute",
      insetBlock: 0,
      right: 0,
      width: "5em",
      display: "grid",
      gridTemplateColumns: "1fr 1fr",
      alignItems: "baseline",
      fontSize: font.size.xs,
      lineHeight: `calc(${font.size.sm} * 1.55)`,
      background: tint(color.surface, 30),
      transform: "translateX(100%)",
      transition: slide,
      pointerEvents: "none",
      selectors: {
        [`${diff}[data-nums-open] &`]: { transform: "translateX(0)" },
        [`${diff}[data-nums-sliding] &`]: {
          transform: `translateX(${numsShift})`,
          transition: "none",
          willChange: "transform",
        },
      },
    },
    [responsive.reducedMotion]: { transition: "none" },
  },
});

export const number = style({
  paddingRight: space[1.5],
  textAlign: "right",
  color: color.textMuted,
  opacity: 0.7,
  fontVariantNumeric: "tabular-nums",
  userSelect: "none",
  "@media": {
    [compact]: {
      paddingRight: space[1],
    },
  },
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
/** A line being edited: the text's own box, typed into. */
export const edit = style([text, {
  display: "block",
  width: "100%",
  margin: 0,
  padding: 0,
  paddingRight: space[2],
  border: 0,
  outline: "none",
  resize: "none",
  overflow: "hidden",
  background: "transparent",
  font: "inherit",
  lineHeight: "inherit",
  caretColor: color.text,
}]);
export const muted = style({ color: color.textMuted, fontStyle: "italic" });
export const note = style({
  color: color.textMuted,
  padding: `${space[1.5]} ${space[3]}`,
  fontFamily: font.family.ui,
  fontSize: font.size.sm,
});
