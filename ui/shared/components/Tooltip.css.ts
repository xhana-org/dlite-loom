import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../tokens/theme.css";

const { color, font, icon, stroke, shadow, radius, space, container } = vars;
const line = `${stroke[1]} solid ${color.border}`;
export const tooltip = style({
  position: "fixed",
  inset: "auto",
  margin: 0,
  pointerEvents: "none",
  maxWidth: container.sm,
  background: color.bg,
  color: color.text,
  border: line,
  boxShadow: shadow.float,
  borderRadius: radius.xl,
  padding: `${space[1.5]} ${space[2.5]}`,
  fontSize: font.size.xs,
  overflowWrap: "anywhere",
  selectors: {
    "&[data-rich=yes]": { padding: `${space[2]} ${space[3]}` },
    "&[data-interactive=yes]": { pointerEvents: "auto" },
  },
});

export const body = style({
  display: "grid",
  gap: space[1],
});

export const head = style({
  display: "flex",
  alignItems: "center",
  gap: space[1.5],
});

export const glyph = style({
  display: "inline-flex",
  alignItems: "center",
  flexShrink: 0,
  color: color.textMuted,
});
globalStyle(`${glyph} > svg`, { width: icon.sm, height: icon.sm });

export const title = style({
  fontSize: font.size.sm,
  whiteSpace: "pre-line",
  selectors: {
    "&[data-strong=yes]": { fontWeight: font.weight.medium },
  },
});

export const description = style({
  margin: 0,
  color: color.textMuted,
  lineHeight: 1.45,
  whiteSpace: "pre-line",
});

export const action = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  marginLeft: "auto",
  padding: `0 0 0 ${space[2]}`,
  flexShrink: 0,
  border: 0,
  background: "transparent",
  color: color.accent,
  font: "inherit",
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  selectors: {
    "&:hover": { textDecoration: "underline" },
    "&:focus-visible": { outline: `${stroke[1]} solid ${color.accent}`, outlineOffset: space[0.5], borderRadius: radius.xs },
  },
});
globalStyle(`${action} > svg`, { width: icon.sm, height: icon.sm, flexShrink: 0 });
