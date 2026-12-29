import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { container, responsive } from "../../../shared/tokens/responsive";
import { syntaxKindColors } from "../../../shared/tokens/syntax";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, space, stroke } = vars;
const compactMedia = responsive.compact;


export const code = style({
  flex: 1,
  minHeight: 0,
  overflow: "auto",
  background: color.bg,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  lineHeight: 1.65,
  tabSize: 4,
  userSelect: "text",
  paddingBlock: space[2.5],
  WebkitOverflowScrolling: "touch",
  selectors: {
    "&[data-compact=yes]": {
      flex: "none",
      maxHeight: "24em",
      fontSize: font.size.xs,
      lineHeight: 1.55,
      paddingBlock: space[1.5],
      borderRadius: radius.md,
      background: color.surface,
    },
  },
  "@media": {
    [compactMedia]: {
      fontSize: font.size.xs,
      lineHeight: 1.6,
    },
  },
  "@container": {
    [container.narrow]: {
      fontSize: font.size.xs,
      lineHeight: 1.6,
    },
  },
});

for (const [kind, tone] of Object.entries(syntaxKindColors)) {
  globalStyle(`${code} [data-syntax="${kind}"]`, { color: tone });
}

export const row = style({
  display: "grid",
  gridTemplateColumns: "3.75rem minmax(0, 1fr)",
  minWidth: "100%",
  paddingRight: space[4],
  selectors: {
    "&[data-current=yes]": {
      background: tint(color.accent, 12),
      boxShadow: `inset ${stroke[2]} 0 0 ${color.accent}`,
    },
    "&[data-diff=yes]": {
      gridTemplateColumns: "1.75rem minmax(0, 1fr)",
      paddingRight: space[3],
    },
    '&[data-change="+"]': {
      background: vars.git.addedBg,
    },
    '&[data-change="-"]': {
      background: vars.git.removedBg,
    },
  },
  "@media": {
    [compactMedia]: {
      gridTemplateColumns: "2.75rem minmax(0, 1fr)",
      paddingRight: space[3],
    },
  },
  "@container": {
    [container.narrow]: {
      gridTemplateColumns: "2.75rem minmax(0, 1fr)",
      paddingRight: space[3],
    },
  },
});

globalStyle(`${code}[data-wrap=no] .${row}`, {
  width: "max-content",
});

/** The line number or the change sign (`data-mark`), drawn and not text: a selection dragged over it stays on the line. */
export const gutter = style({
  "::before": { content: "attr(data-mark)" },
  paddingRight: space[3],
  textAlign: "right",
  color: color.textMuted,
  fontVariantNumeric: "tabular-nums",
  userSelect: "none",
  opacity: 0.72,
  selectors: {
    '&[data-change="+"]': {
      color: vars.git.added,
      opacity: 1,
    },
    '&[data-change="-"]': {
      color: vars.git.removed,
      opacity: 1,
    },
    [`${row}[data-diff=yes] &[data-change="+"]`]: {
      textAlign: "center",
      paddingRight: 0,
    },
    [`${row}[data-diff=yes] &[data-change="-"]`]: {
      textAlign: "center",
      paddingRight: 0,
    },
    [`${row}[data-diff=yes] &[data-change=" "]`]: {
      textAlign: "center",
      paddingRight: 0,
    },
  },
  "@media": {
    [compactMedia]: {
      paddingRight: space[2],
    },
  },
  "@container": {
    [container.narrow]: {
      paddingRight: space[2],
    },
  },
});

export const lineText = style({
  minWidth: 0,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  wordBreak: "break-word",
});

globalStyle(`${code}[data-wrap=no] .${lineText}`, {
  whiteSpace: "pre",
  overflowWrap: "normal",
  wordBreak: "normal",
});

globalStyle(`${code} mark`, {
  background: color.accent,
  color: color.onAccent,
  borderRadius: radius.xs,
});
