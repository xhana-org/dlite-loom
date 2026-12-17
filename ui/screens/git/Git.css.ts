import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, icon, radius, size, space, stroke } = vars;
const { compact, touch } = responsive;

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
  // The scrollbar's room is kept on both edges, so the left and right margins stay equal.
  scrollbarGutter: "stable both-edges",
  display: "flex",
  flexDirection: "column",
  gap: space[1.5],
  padding: `0 4% ${space[5]}`,
  // A phone scrolls by touch and shows no scrollbar room at all: the margins are equal and the bar
  // still meets the drawer button, which sits at a fixed place in the pane.
  "@media": { [compact]: { padding: `0 ${space[3]} ${space[5]}`, scrollbarGutter: "auto", scrollbarWidth: "none" } },
});

/** The bar and the new-branch row stay on top while the floors scroll under them. */
export const header = style({
  position: "sticky",
  top: 0,
  zIndex: vars.zIndex.raised,
  display: "grid",
  gap: space[2],
  paddingTop: space[3],
  // With the column's own gap under it, about half the space it had: the floors sit close to the bar.
  paddingBottom: space[1],
  background: color.bg,
  // A phone's drawer button floats at the pane's top left (MainShell drawerTrigger): the bar sits
  // level with it and holds it at its left end.
  "@media": { [compact]: { paddingTop: space[2.5] } },
});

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
  "@media": { [compact]: {
    flexWrap: "wrap", height: "auto", minHeight: size[12], rowGap: space[1.5], borderRadius: radius["3xl"],
    // The bar takes in the drawer button: its left edge meets the button's, and the project starts past it.
    marginInlineStart: `calc(${space[2.5]} - ${space[3]})`,
    paddingInlineStart: `calc(${size[12]} + ${space[2]})`,
  } },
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
  // On a phone the capsule's own line spans the bar, under the drawer button too.
  "@media": { [compact]: {
    order: 1, flexBasis: "100%", minHeight: size[10],
    marginInline: `calc(${space[3]} - ${size[12]} - ${space[2]}) 0`,
  } },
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
/** The bar's inner height: its height less its edge and inset. The tool chip and its round buttons
 * take it as a fixed length, so the chip's width is known before layout and the buttons fit it. On a
 * phone it also sets the bar's first line, so the drawer button, the project and branch, and the
 * chip share one centre line, and the chip sits the same inset from the corner as the commit capsule. */
const inner = `calc(${size[12]} - 2 * ${space[1]} - 2 * ${stroke[1]})`;
export const tools = style({
  display: "flex",
  alignItems: "center",
  height: inner,
  marginInlineStart: "auto",
  // The same inset on every side, so each round button is concentric with the chip's round ends.
  padding: stroke[2],
  gap: space[1],
  borderRadius: radius.full,
  background: tint(color.text, 6),
  flex: "none",
});

export const tool = style({});
globalStyle(`button.${tool}${tool}`, {
  display: "grid",
  placeItems: "center",
  // Round: as wide as it is tall, whatever height its row gives it.
  width: "auto",
  height: size[8],
  aspectRatio: "1",
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  flex: "none",
});
const toolSize = `calc(${inner} - 2 * ${stroke[2]})`;
globalStyle(`${tools} > button.${tool}${tool}`, { width: toolSize, height: toolSize });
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
  width: size[8],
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
