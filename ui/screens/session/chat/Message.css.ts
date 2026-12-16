import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, stroke, space } = vars;
const border = stroke[1] + " solid " + color.border;

// Agent replies read as plain text on the page; only the user's input keeps a bubble.
export const message = style({
  position: "relative",
  maxWidth: "100%",
  marginBlock: space[2.5],
  selectors: {
    "&[data-kind=input]": {
      width: "fit-content",
      maxWidth: "94%",
      marginLeft: "auto",
      padding: `${space[3]} ${space[4]} ${space[3]}`,
      borderRadius: `${radius["2xl"]} ${radius.sm} ${radius["2xl"]} ${radius["2xl"]}`,
      background: color.selected,
      border: `${stroke[1]} solid ${tint(color.accent, 40)}`,
    },
    "&[data-kind=thought], &[data-kind=tool]": {
      marginBlock: space[1.5],
      fontSize: font.size.sm,
    },
    "&[data-kind=thought]": { color: color.textMuted },
  },
});

globalStyle(message + " details", { overflow: "clip" });
globalStyle(message + " summary", {
  cursor: "pointer",
  fontWeight: font.weight.medium,
  overflowWrap: "anywhere",
});

export const content = style({
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  minWidth: 0,
});

export const children = style({
  marginTop: space[1.5],
  paddingLeft: space[3.5],
  borderLeft: border,
  minWidth: 0,
});

/** A reply's Markdown: prose, lists, tables and code as the agent wrote them. */
export const markdown = style({ overflowWrap: "anywhere", minWidth: 0 });
globalStyle(`${markdown} > :first-child`, { marginTop: 0 });
globalStyle(`${markdown} > :last-child`, { marginBottom: 0 });
globalStyle(`${markdown} :is(h1, h2, h3, h4)`, {
  fontSize: font.size.base,
  fontWeight: font.weight.semibold,
  marginBlock: `${space[4]} ${space[2]}`,
});
globalStyle(`${markdown} :is(ul, ol)`, { paddingLeft: space[5] });
globalStyle(`${markdown} code`, {
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  padding: `0 ${space[1]}`,
  borderRadius: radius.xs,
  background: color.surface,
});
globalStyle(`${markdown} pre`, {
  overflowX: "auto",
  padding: space[3],
  borderRadius: radius.md,
  background: color.surface,
  border,
});
globalStyle(`${markdown} pre code`, { padding: 0, background: "none" });
globalStyle(`${markdown} table`, { borderCollapse: "collapse", display: "block", overflowX: "auto" });
globalStyle(`${markdown} :is(th, td)`, { padding: `${space[1]} ${space[2]}`, border });
globalStyle(`${markdown} blockquote`, { margin: 0, paddingLeft: space[3], borderLeft: border, color: color.textMuted });
globalStyle(`${markdown} a`, { color: color.accent, cursor: "pointer" });

export const copy = style({
  position: "absolute",
  top: `calc(-1 * ${space[1]})`,
  right: 0,
  padding: `${space[0.5]} ${space[2]}`,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  color: color.textMuted,
  background: color.bg,
  border,
  borderRadius: radius.md,
  opacity: 0,
  userSelect: "none",
  selectors: { "article:hover > &, &:focus-visible": { opacity: 1 } },
});

export const code = style({
  margin: `${space[1]} 0`,
  padding: space[2],
  maxHeight: "24em",
  overflow: "auto",
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  lineHeight: 1.55,
  borderRadius: radius.md,
  background: color.surface,
});

export const tool = style({ display: "inline-flex", alignItems: "baseline", gap: space[2], minWidth: 0 });
export const toolState = style({
  flexShrink: 0,
  fontSize: font.size.xs,
  color: color.textMuted,
  selectors: {
    "&[data-status=in_progress], &[data-status=pending]": { color: color.accent },
    "&[data-status=failed]": { color: color.danger },
  },
});
export const toolTitle = style({ overflowWrap: "anywhere" });
export const toolKind = style({ flexShrink: 0, fontSize: font.size.xs, fontWeight: font.weight.normal, color: color.textMuted });

export const diff = style({ margin: `${space[1]} 0` });
globalStyle(`${diff} figcaption`, { fontFamily: font.family.mono, fontSize: font.size.xs, color: color.textMuted, cursor: "pointer" });
globalStyle(`${diff} [data-change="-"]`, { color: color.danger });
globalStyle(`${diff} [data-change="+"]`, { color: color.mint });

export const files = style({
  display: "flex",
  flexWrap: "wrap",
  gap: space[1.5],
  margin: `${space[1.5]} 0 0`,
  padding: 0,
  listStyle: "none",
  fontSize: font.size.xs,
});
globalStyle(`${files} [data-link]`, {
  padding: `0 ${space[2]}`,
  borderRadius: radius.full,
  border,
  cursor: "pointer",
  color: color.text,
});

export const plan = style({ margin: 0, paddingLeft: space[5], fontSize: font.size.sm });
globalStyle(`${plan} [data-status=completed]`, { color: color.textMuted, textDecoration: "line-through" });
globalStyle(`${plan} [data-status=in_progress]`, { color: color.accent, fontWeight: font.weight.medium });

export const image = style({ maxWidth: "100%", borderRadius: radius.md });

/** Where a new agent session took over: the agent does not remember what is above. */
export const divider = style({
  display: "grid",
  gap: space[0.5],
  marginBlock: space[5],
  padding: `${space[2.5]} ${space[3]}`,
  borderBlock: `${stroke[1]} dashed ${color.accent}`,
  textAlign: "center",
  fontSize: font.size.xs,
  color: color.textMuted,
});
globalStyle(`${divider} strong`, { color: color.text, fontSize: font.size.sm });

/** How a turn ended: muted, under its answer. */
export const end = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: space[2.5],
  margin: `${space[1]} 0 ${space[4]}`,
  fontSize: font.size.xs,
  color: color.textMuted,
  fontVariantNumeric: "tabular-nums",
  selectors: { "&[data-stop=cut], &[data-stop=refusal]": { color: color.danger } },
});

export const metric = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[0.5],
  cursor: "pointer",
  transition: `color ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&[data-age=warn]": { color: color.gold },
    "&[data-age=stale]": { color: color.danger },
    "&:hover": { color: color.text, fontWeight: font.weight.semibold },
    "&[data-age=warn]:hover": { color: color.gold },
    "&[data-age=stale]:hover": { color: color.danger },
  },
});
globalStyle(`${metric} > svg`, { width: icon.sm, height: icon.sm, flexShrink: 0 });
globalStyle(`${metric}:hover > svg`, { strokeWidth: 2.4 });
