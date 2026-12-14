import { globalStyle, style, styleVariants } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, space, font, radius } = vars;

const border = "1px solid " + color.border;
export { empty } from "./Git.css";
export const stack = style({
  overflow: "auto",
  flex: 1,
  padding: `${space.md} 4% ${space.lg}`,
  display: "flex",
  flexDirection: "column",
  gap: 6,
  scrollbarGutter: "stable",
});

/** A floor of the stack: the gutter shows its floor number, the card its change set. */
export const floor = style({
  display: "grid",
  gridTemplateColumns: "2.5em minmax(0,1fr)",
  gap: space.sm,
  alignItems: "start",
});
export const level = style({
  color: color.textMuted,
  textAlign: "right",
  fontVariantNumeric: "tabular-nums",
  paddingTop: 9,
  fontSize: font.size.sm,
});
export const card = style({
  border,
  borderRadius: radius.md,
  background: color.surface,
  borderLeftWidth: 4,
  minWidth: 0,
  boxShadow: "0 3px 0 -1px " + color.border,
});
export const tone = styleVariants({
  unstaged: { borderLeftColor: color.gold },
  staged: { borderLeftColor: color.accentCalm },
  commit: { borderLeftColor: color.accentCalm },
});
export const head = style({
  display: "flex",
  gap: space.sm,
  alignItems: "center",
  width: "100%",
  textAlign: "left",
  padding: `${space.sm} ${space.md}`,
  background: "transparent",
  border: "none",
  color: color.text,
  cursor: "pointer",
  minWidth: 0,
});
export const badge = style({
  fontFamily: font.family.mono,
  fontSize: "0.8em",
  padding: "1px 6px",
  borderRadius: radius.sm,
  background: color.bg,
  color: color.textMuted,
  flex: "none",
});
export const title = style({
  flex: 1,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  minWidth: 0,
});
export const meta = style({
  color: color.textMuted,
  fontSize: font.size.sm,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
});
export const plus = style({ color: color.accentCalm });
export const minus = style({ color: color.danger });
export const files = style({ borderTop: border, padding: `${space.xs} 0` });
export const file = style({
  display: "flex",
  gap: space.sm,
  alignItems: "center",
  width: "100%",
  textAlign: "left",
  background: "transparent",
  border: "none",
  color: color.text,
  padding: `3px ${space.md}`,
  cursor: "pointer",
  fontSize: font.size.sm,
  minWidth: 0,
});
globalStyle(file + ":hover", { background: color.raised });
export const letter = style({
  fontFamily: font.family.mono,
  width: "1.2em",
  textAlign: "center",
  flex: "none",
});
export const letterTone = styleVariants({
  added: { color: color.accentCalm },
  untracked: { color: color.accentCalm },
  deleted: { color: color.danger },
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
export const patch = style({
  margin: `2px ${space.md} ${space.sm}`,
  border,
  borderRadius: radius.sm,
  background: color.bg,
  overflowX: "auto",
  fontFamily: font.family.mono,
  fontSize: "0.8rem",
  lineHeight: 1.45,
});
export const hunkHead = style({
  color: color.violet,
  background: color.raised,
  padding: `2px ${space.sm}`,
  whiteSpace: "pre",
});
export const line = style({
  display: "grid",
  gridTemplateColumns: "3.5em 3.5em 1.2em max-content",
  whiteSpace: "pre",
  minWidth: "100%",
});
globalStyle(line + " > span:nth-child(-n+2)", {
  color: color.textMuted,
  textAlign: "right",
  paddingRight: 6,
  userSelect: "none",
});
export const lineTone = styleVariants({
  context: {},
  added: { background: `rgb(from ${color.accentCalm} r g b / 0.12)` },
  removed: { background: `rgb(from ${color.danger} r g b / 0.12)` },
  "no-newline": { color: color.textMuted, fontStyle: "italic" },
});
export const note = style({
  color: color.textMuted,
  padding: `${space.xs} ${space.md}`,
  fontSize: font.size.sm,
});
export const base = style([floor, {}]);
export const baseCard = style({
  border: `1px dashed ${color.border}`,
  borderRadius: radius.md,
  padding: `${space.sm} ${space.md}`,
  color: color.textMuted,
  fontSize: font.size.sm,
});
