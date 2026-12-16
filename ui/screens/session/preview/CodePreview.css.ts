import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, space, stroke } = vars;
const compactMedia = responsive.compact;

export const shikiColors: Record<string, string> = {
  "var(--shiki-foreground)": color.text,
  "var(--shiki-token-link)": color.accent,
  "var(--shiki-token-string)": color.mint,
  "var(--shiki-token-comment)": color.textMuted,
  "var(--shiki-token-constant)": color.accent,
  "var(--shiki-token-keyword)": color.danger,
  "var(--shiki-token-parameter)": color.gold,
  "var(--shiki-token-function)": color.violet,
  "var(--shiki-token-string-expression)": color.mint,
  "var(--shiki-token-punctuation)": color.text,
  "var(--shiki-token-inserted)": color.mint,
  "var(--shiki-token-deleted)": color.danger,
  "var(--shiki-token-changed)": color.gold,
};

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
});

for (const [token, tone] of Object.entries(shikiColors)) {
  globalStyle(`${code} [data-syntax="${token}"]`, { color: tone });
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
      background: tint(color.mint, 10),
    },
    '&[data-change="-"]': {
      background: tint(color.danger, 10),
    },
  },
  "@media": {
    [compactMedia]: {
      gridTemplateColumns: "2.75rem minmax(0, 1fr)",
      paddingRight: space[3],
    },
  },
});

globalStyle(`${code}[data-wrap=no] .${row}`, {
  width: "max-content",
});

export const gutter = style({
  paddingRight: space[3],
  textAlign: "right",
  color: color.textMuted,
  fontVariantNumeric: "tabular-nums",
  userSelect: "none",
  opacity: 0.72,
  selectors: {
    '&[data-change="+"]': {
      color: color.mint,
      opacity: 1,
      textAlign: "center",
      paddingRight: 0,
    },
    '&[data-change="-"]': {
      color: color.danger,
      opacity: 1,
      textAlign: "center",
      paddingRight: 0,
    },
    '&[data-change=" "]': {
      textAlign: "center",
      paddingRight: 0,
    },
  },
  "@media": {
    [compactMedia]: {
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
  color: color.ink,
  borderRadius: radius.xs,
});
