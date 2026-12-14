import { globalStyle, style, styleVariants } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, space, stroke } = vars;

const border = stroke[1] + " solid " + color.border;
export { empty } from "./Git.css";
export const stack = style({
  overflow: "auto",
  flex: 1,
  padding: `${space[3]} 4% ${space[5]}`,
  display: "flex",
  flexDirection: "column",
  gap: space[1.5],
  scrollbarGutter: "stable",
});

/** A floor of the stack: the gutter shows its floor number, the card its change set. */
export const floor = style({
  display: "grid",
  gridTemplateColumns: "2.5em minmax(0,1fr)",
  gap: space[2],
  alignItems: "start",
});
export const level = style({
  color: color.textMuted,
  textAlign: "right",
  fontVariantNumeric: "tabular-nums",
  paddingTop: space[2.5],
  fontSize: font.size.xs,
});
export const card = style({
  border,
  borderRadius: radius.lg,
  background: color.surface,
  borderLeftWidth: stroke[4],
  minWidth: 0,
  boxShadow: "0 3px 0 -1px " + color.border,
});
export const tone = styleVariants({
  unstaged: { borderLeftColor: color.gold },
  staged: { borderLeftColor: color.accent },
  commit: { borderLeftColor: color.accent },
});
export const head = style({
  display: "flex",
  gap: space[2],
  alignItems: "center",
  width: "100%",
  textAlign: "left",
  padding: `${space[2]} ${space[3]}`,
  background: "transparent",
  border: "none",
  color: color.text,
  cursor: "pointer",
  minWidth: 0,
});
export const badge = style({
  fontFamily: font.family.mono,
  fontSize: "0.8em",
  padding: `${space[0.5]} ${space[1.5]}`,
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
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
});
export const plus = style({ color: color.accent });
export const minus = style({ color: color.danger });
export const files = style({ borderTop: border, padding: `${space[1]} 0` });
export const file = style({
  display: "flex",
  gap: space[2],
  alignItems: "center",
  width: "100%",
  textAlign: "left",
  background: "transparent",
  border: "none",
  color: color.text,
  padding: `${space[1]} ${space[3]}`,
  cursor: "pointer",
  fontSize: font.size.xs,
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
  added: { color: color.accent },
  untracked: { color: color.accent },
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
  margin: `${space[0.5]} ${space[3]} ${space[2]}`,
  border,
  borderRadius: radius.sm,
  background: color.bg,
  overflowX: "auto",
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  lineHeight: 1.45,
});
export const hunkHead = style({
  color: color.violet,
  background: color.raised,
  padding: `${space[0.5]} ${space[2]}`,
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
  paddingRight: space[1.5],
  userSelect: "none",
});
export const lineTone = styleVariants({
  context: {},
  added: { background: `rgb(from ${color.accent} r g b / 0.12)` },
  removed: { background: `rgb(from ${color.danger} r g b / 0.12)` },
  "no-newline": { color: color.textMuted, fontStyle: "italic" },
});
export const note = style({
  color: color.textMuted,
  padding: `${space[1]} ${space[3]}`,
  fontSize: font.size.xs,
});
export const base = style([floor, {}]);
export const baseCard = style({
  border: `${stroke[1]} dashed ${color.border}`,
  borderRadius: radius.lg,
  padding: `${space[2]} ${space[3]}`,
  color: color.textMuted,
  fontSize: font.size.xs,
});
