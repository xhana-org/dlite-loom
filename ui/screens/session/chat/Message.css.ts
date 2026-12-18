import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";
import { syntaxColors } from "../../../shared/tokens/syntax";

const { color, font, icon, markdown: mdToken, motion, radius, stroke, space } = vars;
const border = stroke[1] + " solid " + color.border;

/** Who sent an input that came from another agent's seat. */
export const origin = style({
  display: "block",
  fontSize: font.size.xs,
  color: color.textMuted,
});

/** User prompt wrapper so the copy button sits cleanly at the bubble's bottom-right. */
export const inputWrap = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-end",
  marginBlock: space[2.5],
});

export const inputActions = style({
  display: "flex",
  justifyContent: "flex-end",
  marginTop: space[0.5],
  userSelect: "none",
});

// Agent replies read as plain text on the page; only the user's input keeps a bubble.
export const message = style({
  position: "relative",
  maxWidth: "100%",
  marginBlock: space[2.5],
  selectors: {
    "&[data-kind=input]": {
      width: "fit-content",
      maxWidth: "94%",
      marginBlock: 0,
      marginLeft: "auto",
      padding: `${space[2]} ${space[4]} ${space[2]}`,
      borderRadius: `${radius["2xl"]} ${radius.sm} ${radius["2xl"]} ${radius["2xl"]}`,
      background: color.surface,
      border: `${stroke[1]} solid ${tint(color.accent, 40)}`,
    },
    "&[data-kind=thought], &[data-kind=tool], &[data-kind=group], &[data-kind=plan], &[data-kind=content]": {
      marginBlock: space[1],
      fontSize: font.size.xs,
      lineHeight: 1.45,
    },
    "&[data-kind=thought]": { color: color.textMuted },
    "&[data-copy-block]": {
      cursor: "pointer",
      userSelect: "none",
      transition: `opacity ${motion.duration.fast} ${motion.ease.standard}`,
    },
    "&[data-copy-block][data-copy-selected=no]": {
      opacity: 0.5,
    },
    "&[data-copy-block][data-copy-selected=no]:hover": {
      opacity: 0.85,
    },
  },
});

globalStyle(message + " details", { overflow: "clip" });
globalStyle(message + " summary", {
  display: "flex",
  alignItems: "baseline",
  gap: space[1.5],
  cursor: "pointer",
  fontWeight: font.weight.medium,
  listStyle: "none",
});
globalStyle(`${message} summary::-webkit-details-marker`, { display: "none" });
globalStyle(`${message} summary::before`, {
  content: '"▸"',
  display: "inline-block",
  flexShrink: 0,
  width: "0.85em",
  color: color.textMuted,
  transition: `transform ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`${message} details[open]:not([data-closing]) > summary::before`, {
  transform: "rotate(90deg)",
});

export const content = style({
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  minWidth: 0,
});

export const children = style({
  marginTop: space[1],
  paddingLeft: space[3],
  borderLeft: border,
  minWidth: 0,
});
globalStyle(`${children} ${message}`, {
  marginBlock: space[0.5],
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
globalStyle(`${markdown} :is(h1, h2)`, {
  color: color.text,
  paddingBottom: space[1],
  borderBottom: `${stroke[1]} solid ${tint(color.line, 45)}`,
});
globalStyle(`${markdown} :is(h3, h4)`, {
  color: mdToken.heading,
});
globalStyle(`${markdown} :is(ul, ol)`, { paddingLeft: space[5] });
globalStyle(`${markdown} li::marker`, { color: mdToken.marker });
globalStyle(`${markdown} code`, {
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  padding: `0 ${space[1]}`,
  borderRadius: radius.xs,
  background: color.surface,
  color: mdToken.code,
});
globalStyle(`${markdown} pre`, {
  overflowX: "auto",
  padding: space[3],
  borderRadius: radius.md,
  background: color.surface,
  border,
});
globalStyle(`${markdown} pre code`, { padding: 0, background: "none", color: "inherit" });
for (const [token, tone] of Object.entries(syntaxColors)) {
  globalStyle(`${markdown} pre code [data-syntax="${token}"]`, { color: tone });
}
globalStyle(`${markdown} table`, { borderCollapse: "collapse", display: "block", overflowX: "auto" });
globalStyle(`${markdown} :is(th, td)`, { padding: `${space[1]} ${space[2]}`, border });
globalStyle(`${markdown} th`, {
  background: color.surface,
  color: color.text,
  fontWeight: font.weight.semibold,
  textAlign: "left",
});
globalStyle(`${markdown} tbody tr:nth-child(even)`, {
  background: tint(color.surface, 45),
});
globalStyle(`${markdown} blockquote`, {
  margin: `${space[2]} 0`,
  padding: `${space[1.5]} ${space[3]}`,
  borderLeft: `${stroke[2]} solid ${tint(mdToken.quote, 65)}`,
  borderRadius: `0 ${radius.sm} ${radius.sm} 0`,
  background: tint(mdToken.quote, 6),
  color: color.textMuted,
});
globalStyle(`${markdown} hr`, {
  border: 0,
  borderTop: `${stroke[1]} solid ${tint(color.line, 50)}`,
  marginBlock: space[4],
});
globalStyle(`${markdown} :is(s, del)`, {
  color: mdToken.del,
  textDecorationColor: tint(mdToken.del, 65),
});
globalStyle(`${markdown} strong`, {
  color: mdToken.strong,
  fontWeight: font.weight.semibold,
});
globalStyle(`${markdown} a`, {
  color: mdToken.link,
  cursor: "pointer",
  textDecoration: "underline",
  textDecorationColor: tint(mdToken.link, 45),
  textUnderlineOffset: "3px",
  borderRadius: radius.xs,
  transition: `color ${motion.duration.fast} ${motion.ease.standard}, background-color ${motion.duration.fast} ${motion.ease.standard}, text-decoration-color ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`${markdown} a:hover, ${markdown} a:focus-visible`, {
  textDecorationColor: mdToken.link,
  background: tint(mdToken.link, 12),
});
globalStyle(`${markdown} a strong`, {
  color: "inherit",
});
globalStyle(`${markdown} code[data-link]`, {
  color: mdToken.link,
  cursor: "pointer",
  background: tint(mdToken.link, 10),
  border: `${stroke[1]} solid ${tint(mdToken.link, 24)}`,
  textDecoration: "underline",
  textDecorationColor: tint(mdToken.link, 45),
  textUnderlineOffset: "2px",
  transition: `background-color ${motion.duration.fast} ${motion.ease.standard}, border-color ${motion.duration.fast} ${motion.ease.standard}, text-decoration-color ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`${markdown} code[data-link]:hover, ${markdown} code[data-link]:focus-visible`, {
  background: tint(mdToken.link, 18),
  borderColor: tint(mdToken.link, 50),
  textDecorationColor: mdToken.link,
});

const copiedJump = keyframes({
  "0%": { opacity: 0, transform: "translateY(-5px)" },
  "40%": { opacity: 1, transform: "translateY(2px)" },
  "70%": { opacity: 1, transform: "translateY(-1.5px)" },
  "100%": { opacity: 1, transform: "translateY(0)" },
});

export const copiedWave = style({
  display: "inline-flex",
  alignItems: "center",
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  lineHeight: 1,
});

export const copiedChar = style({
  display: "inline-block",
  animation: `${copiedJump} 420ms cubic-bezier(0.22, 1, 0.36, 1) both`,
  selectors: {
    "&:nth-child(2)": { animationDelay: "45ms" },
    "&:nth-child(3)": { animationDelay: "90ms" },
    "&:nth-child(4)": { animationDelay: "135ms" },
    "&:nth-child(5)": { animationDelay: "180ms" },
    "&:nth-child(6)": { animationDelay: "225ms" },
  },
});

export const iconAction = style({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1],
  padding: `${space[1.5]} ${space[2.5]}`,
  borderRadius: radius.full,
  border: `${stroke[1]} solid transparent`,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  userSelect: "none",
  transition: `color ${motion.duration.fast} ${motion.ease.standard}, background-color ${motion.duration.fast} ${motion.ease.standard}, border-color ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&:enabled:hover, &:enabled:focus-visible": {
      color: color.text,
      background: color.hover,
    },
    "&[data-cancel=yes]": {
      color: color.danger,
      background: tint(color.danger, 10),
      borderColor: tint(color.danger, 30),
    },
    "&[data-cancel=yes]:enabled:hover, &[data-cancel=yes]:enabled:focus-visible": {
      color: color.danger,
      background: tint(color.danger, 18),
      borderColor: tint(color.danger, 45),
    },
    "&[data-inverted=yes]": {
      background: color.accent,
      color: color.bg,
      borderColor: color.accent,
    },
    "&[data-inverted=yes]:enabled:hover, &[data-inverted=yes]:enabled:focus-visible": {
      background: color.accent,
      color: color.bg,
      borderColor: color.accent,
      opacity: 0.9,
    },
    "&[data-copied=yes]:not([data-inverted=yes])": {
      color: color.accent,
    },
    "&:disabled": {
      opacity: 0.35,
      cursor: "default",
    },
  },
});
globalStyle(`${iconAction} > svg`, { width: icon.sm, height: icon.sm, flexShrink: 0 });

export const endActions = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  userSelect: "none",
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

export const tool = style({ display: "flex", flex: "1 1 auto", alignItems: "baseline", gap: space[1.5], minWidth: 0 });
export const toolState = style({
  flexShrink: 0,
  whiteSpace: "nowrap",
  fontSize: font.size.xs,
  color: color.textMuted,
  selectors: {
    "&[data-status=in_progress], &[data-status=pending]": { color: color.accent },
    "&[data-status=partial]": { color: color.gold },
    "&[data-status=failed]": { color: color.danger },
  },
});
export const toolTitle = style({
  flex: "0 1 auto",
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});
globalStyle(`${message} details[open] > summary ${toolTitle}`, {
  whiteSpace: "normal",
  overflowWrap: "anywhere",
});
globalStyle(`${message}[data-kind=thought] ${markdown} :is(h1, h2, h3, h4), ${message}[data-kind=thought] ${markdown} code`, {
  fontSize: font.size.xs,
});
export const toolKind = style({ flexShrink: 0, whiteSpace: "nowrap", fontSize: font.size.xs, fontWeight: font.weight.normal, color: color.textMuted });

export const diff = style({ margin: `${space[1]} 0` });
globalStyle(`${diff} figcaption`, { fontFamily: font.family.mono, fontSize: font.size.xs, color: mdToken.link, cursor: "pointer" });
globalStyle(`${diff} figcaption:hover`, { textDecoration: "underline", textUnderlineOffset: "2px" });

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
  border: `${stroke[1]} solid ${tint(mdToken.link, 30)}`,
  cursor: "pointer",
  color: mdToken.link,
  background: tint(mdToken.link, 8),
  transition: `background-color ${motion.duration.fast} ${motion.ease.standard}, border-color ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`${files} [data-link]:hover`, {
  background: tint(mdToken.link, 16),
  borderColor: tint(mdToken.link, 55),
});

export const plan = style({ margin: 0, paddingLeft: space[5], fontSize: font.size.xs });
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
globalStyle(`${divider} strong`, { color: color.text, fontSize: font.size.xs });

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
