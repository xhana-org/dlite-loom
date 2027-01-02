import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { syntaxKindColors } from "../../../shared/tokens/syntax";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, markdown: mdToken, motion, radius, stroke, space } = vars;
const border = stroke[1] + " solid " + color.border;

/** Prose, lists, tables and code as they were written. */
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
  borderBottom: `${stroke[1]} solid ${color.border}`,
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
  // Long lines fold; text copied from them keeps its own line breaks only.
  whiteSpace: "pre-wrap",
});
globalStyle(`${markdown} pre code`, { padding: 0, background: "none", color: "inherit" });
for (const [kind, tone] of Object.entries(syntaxKindColors)) {
  globalStyle(`${markdown} pre code [data-syntax="${kind}"]`, { color: tone });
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
  borderTop: `${stroke[1]} solid ${color.border}`,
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

globalStyle(`${markdown} [data-math="display"]`, {
  display: "block",
  overflowX: "auto",
  paddingBlock: space[1],
});
globalStyle(`${markdown} [data-math="inline"]`, {
  display: "inline-block",
  maxWidth: "100%",
  overflowX: "auto",
  verticalAlign: "middle",
});
globalStyle(`${markdown} .katex-display > .katex`, { minWidth: "max-content" });
globalStyle(`${markdown} pre:has(> code > img)`, {
  background: "none",
  border: 0,
  padding: `${space[2]} 0`,
  overflowX: "hidden",
});
globalStyle(`${markdown} pre > code > img`, {
  display: "block",
  marginInline: "auto",
  maxWidth: "100%",
  height: "auto",
  borderRadius: radius.sm,
});

// Each code block's copy button sits at its bottom-right, over the block's own background.
globalStyle(`${markdown} pre`, { position: "relative" });
export const codeCopy = style({
  position: "absolute",
  right: space[1],
  bottom: space[1],
  display: "inline-flex",
  borderRadius: radius.full,
  background: color.surface,
});
