import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, icon, radius, size, space, stroke } = vars;
const { compact, touch } = responsive;
/** The floors' columns: floor-number gutter, then the cards. Stack.css lays its floors on these. */
export const gutter = "2.5em minmax(0,1fr)";
export const gutterCompact = "1.75em minmax(0,1fr)";

export const screen = style({
  display: "flex",
  flexDirection: "column",
  height: "100%",
  minHeight: 0,
  background: color.bg,
});

/** One scrolling column for the bar, the notice and the floors, so they share both edges. */
export const body = style({
  flex: 1,
  minHeight: 0,
  overflow: "auto",
  scrollbarGutter: "stable",
  display: "flex",
  flexDirection: "column",
  gap: space[1.5],
  padding: `0 4% ${space[5]}`,
  "@media": { [compact]: { padding: `0 ${space[3]} ${space[5]} ${space[1]}` } },
});

/** The bar and the new-branch row sit in the floors' card column, past the floor-number gutter;
 * they stay on top while the floors scroll under them. */
export const header = style({
  position: "sticky",
  top: 0,
  zIndex: vars.zIndex.raised,
  display: "grid",
  gridTemplateColumns: gutter,
  columnGap: space[2],
  rowGap: space[2],
  paddingBlock: space[3],
  background: color.bg,
  "@media": { [compact]: { gridTemplateColumns: gutterCompact, columnGap: space[1.5] } },
});
globalStyle(`${header} > *`, { gridColumn: 2 });
/** A row outside the header laid on the same columns. */
export const lane = style({
  display: "grid",
  gridTemplateColumns: gutter,
  columnGap: space[2],
  "@media": { [compact]: { gridTemplateColumns: gutterCompact, columnGap: space[1.5] } },
});
globalStyle(`${lane} > *`, { gridColumn: 2 });

/** Project, branch and tools in one pill, like the preview's address bar. */
export const bar = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  minWidth: 0,
  height: size[12],
  padding: `${space[1]} ${space[1]} ${space[1]} ${space[3]}`,
  border: `${stroke[1]} solid ${tint(color.text, 10)}`,
  borderRadius: radius.full,
  background: color.surface,
  fontSize: font.size.sm,
  // A phone puts the commit capsule on its own line under the project and branch.
  "@media": { [compact]: { flexWrap: "wrap", height: "auto", rowGap: space[1.5], borderRadius: radius["3xl"] } },
});
globalStyle(`${bar} svg.lucide`, { width: icon.lg, height: icon.lg, flex: "none" });

export const project = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  minWidth: 0,
  flex: "0 1 auto",
  fontWeight: font.weight.medium,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});
globalStyle(`${project} svg`, { color: color.textMuted });

export const divider = style({
  width: stroke[1],
  height: size[4.5],
  marginInline: space[2],
  background: tint(color.text, 14),
  flex: "none",
});
export const branchIcon = style({ color: color.textMuted });

// The branch picker reads as the bar's text: same size, no field box.
export const branch = style({});
globalStyle(`${bar} select${branch}[data-dropdown]`, {
  flex: "0 1 auto",
  minWidth: 0,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  minHeight: size[8],
  paddingBlock: space[1],
  "@media": { [touch]: { fontSize: font.size.sm, minHeight: size[8] } },
});

export const sync = style({
  color: color.textMuted,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
  flex: "none",
});

/** The commit message and its Commit button, one capsule inside the bar. */
export const commit = style({
  flex: "1 1 14em",
  display: "flex",
  alignItems: "center",
  gap: space[1],
  minWidth: 0,
  alignSelf: "stretch",
  marginInline: space[2],
  padding: `${space[0.5]} ${space[0.5]} ${space[0.5]} ${space[3]}`,
  border: `${stroke[1]} solid ${tint(color.text, 10)}`,
  borderRadius: radius.full,
  background: color.bg,
  transition: `border-color ${vars.motion.duration.fast} ${vars.motion.ease.standard}`,
  selectors: { "&:focus-within": { borderColor: color.line } },
  "@media": { [compact]: { order: 1, flexBasis: "100%", marginInline: 0, minHeight: size[10] } },
});
export const message = style({});
globalStyle(`input.${message}${message}`, {
  flex: 1,
  minWidth: 0,
  height: "100%",
  padding: 0,
  border: "none",
  borderRadius: 0,
  background: "transparent",
  color: color.text,
  fontSize: font.size.sm,
  outline: "none",
  "@media": { [touch]: { fontSize: `max(16px, ${font.size.sm})` } },
});
globalStyle(`input.${message}${message}::placeholder`, { color: color.textMuted });
export const commitButton = style({});
globalStyle(`button.${commitButton}${commitButton}`, {
  flex: "none",
  alignSelf: "stretch",
  padding: `0 ${space[3.5]}`,
  border: "none",
  borderRadius: radius.full,
  background: color.accent,
  color: color.ink,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  cursor: "pointer",
});
globalStyle(`button.${commitButton}${commitButton}:enabled:hover`, { filter: "brightness(1.08)" });
globalStyle(`button.${commitButton}${commitButton}:disabled`, {
  background: tint(color.text, 8),
  color: color.textMuted,
  cursor: "default",
});

/** The round tool chip at the bar's end. */
export const tools = style({
  display: "flex",
  alignItems: "center",
  alignSelf: "stretch",
  marginInlineStart: "auto",
  paddingInline: stroke[2],
  borderRadius: radius.full,
  background: tint(color.text, 6),
  flex: "none",
});

export const tool = style({});
globalStyle(`button.${tool}${tool}`, {
  display: "grid",
  placeItems: "center",
  width: size[9],
  height: "100%",
  minHeight: size[8],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  flex: "none",
});
globalStyle(`button.${tool}${tool}:hover:enabled`, { background: tint(color.text, 8), color: color.text });
globalStyle(`button.${tool}${tool}[aria-pressed=true]`, { color: color.accent });
globalStyle(`button.${tool}${tool}:disabled`, { opacity: 0.35, cursor: "default" });
globalStyle(`${tool} svg.lucide`, { width: icon.lg, height: icon.lg });

const spin = keyframes({ to: { transform: "rotate(360deg)" } });
export const spinning = style({
  animation: `${spin} 0.9s linear infinite`,
  "@media": { [responsive.reducedMotion]: { animation: "none" } },
});

/** New branch: a name, where it starts, and confirm. */
export const create = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  minWidth: 0,
  padding: `${space[1]} ${space[1]} ${space[1]} ${space[3]}`,
  border: `${stroke[1]} solid ${color.line}`,
  borderRadius: radius.full,
  background: color.surface,
  fontSize: font.size.sm,
  "@media": { [compact]: { flexWrap: "wrap", borderRadius: radius["2xl"] } },
});
export const name = style({});
globalStyle(`input.${name}${name}`, {
  flex: "1 1 10em",
  minWidth: 0,
  height: size[8],
  padding: 0,
  border: "none",
  background: "transparent",
  color: color.text,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  outline: "none",
  "@media": { [touch]: { fontSize: `max(16px, ${font.size.sm})` } },
});
globalStyle(`${create} select[data-dropdown]`, {
  flex: "0 1 auto",
  color: color.textMuted,
});
export const confirm = style({});
globalStyle(`button.${confirm}${confirm}`, {
  display: "grid",
  placeItems: "center",
  width: size[9],
  height: size[8],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: color.accent,
  color: color.ink,
  cursor: "pointer",
  flex: "none",
});
globalStyle(`button.${confirm}${confirm}:disabled`, { opacity: 0.35, cursor: "default" });
globalStyle(`${confirm} svg.lucide`, { width: icon.lg, height: icon.lg });

export const notice = style({
  padding: `${space[1]} ${space[1]} ${space[1]} ${space[3]}`,
  border: `${stroke[1]} solid ${tint(color.danger, 50)}`,
  borderRadius: radius.xl,
  color: color.danger,
  whiteSpace: "pre-wrap",
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  display: "flex",
  alignItems: "center",
  gap: space[2],
});
export const empty = style({ color: color.textMuted, padding: space[3], textAlign: "center", marginBlock: "auto" });
export const problem = style({ flex: 1 });
