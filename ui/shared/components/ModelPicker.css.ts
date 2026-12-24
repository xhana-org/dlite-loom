import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { SHEET_PULL_VAR } from "../interactions/sheetPull";
import { tint } from "../tokens/color";
import { responsive } from "../tokens/responsive";
import { vars } from "../tokens/theme.css";

const { color, font, radius, space, stroke, shadow, size, icon: iconSize, motion, container } = vars;
/** The centre of the pane the picker opens over, set when it opens (ModelPicker.tsx). */
export const centerX = "--picker-center-x";
export const centerY = "--picker-center-y";
const width = "--picker-width";

const rise = keyframes({ from: { transform: "translateY(100%)" }, to: { transform: "none" } });
const appear = keyframes({ from: { opacity: 0, scale: ".98" }, to: { opacity: 1, scale: "1" } });

export const sheet = style({
  position: "fixed",
  inset: "auto",
  // Centred on the pane it opens over, kept off the window's edges.
  left: `clamp(calc((var(${width}) + ${space[6]}) / 2), var(${centerX}, 50vw), calc(100vw - (var(${width}) + ${space[6]}) / 2))`,
  top: `var(${centerY}, 50dvh)`,
  translate: "-50% -50%",
  margin: 0,
  vars: { [width]: `min(calc(100vw - ${space[6]}), ${container["3xl"]})` },
  width: `var(${width})`,
  // Fixed height: switching providers never resizes the sheet, and long lists scroll inside.
  height: "min(70dvh, 520px)",
  padding: space[3],
  background: color.surface,
  color: color.text,
  border: `${stroke[1]} solid ${color.line}`,
  borderRadius: radius["3xl"],
  boxShadow: shadow.float,
  overflow: "hidden",
  selectors: {
    "&[data-panes='2']": { vars: { [width]: `min(calc(100vw - ${space[6]}), ${container.lg})` } },
    "&[open]": {
      display: "grid",
      gridTemplateRows: "auto minmax(0,1fr)",
      gap: space[2],
      animation: `${appear} ${motion.duration.fast} ${motion.ease.out}`,
    },
    "&::backdrop": { background: `rgb(from ${color.bg} r g b / .6)` },
  },
  "@media": {
    [responsive.compact]: {
      left: 0,
      right: 0,
      top: "auto",
      bottom: 0,
      translate: "none",
      width: "100%",
      maxWidth: "100%",
      height: "68dvh",
      borderRadius: `${radius["3xl"]} ${radius["3xl"]} 0 0`,
      paddingTop: space[2],
      paddingBottom: `max(${space[3]}, env(safe-area-inset-bottom))`,
      transform: `translateY(var(${SHEET_PULL_VAR}, 0px))`,
      transition: `transform ${motion.duration.base} ${motion.ease.out}`,
      selectors: {
        "&[open]": {
          gridTemplateRows: "auto auto minmax(0,1fr)",
          animation: `${rise} ${motion.duration.base} ${motion.ease.out}`,
        },
        "&[data-pulling]": { transition: "none" },
        "&[data-leaving]": { transform: "translateY(100%)" },
      },
    },
    [`${responsive.compact} and ${responsive.reducedMotion}`]: { transition: "none" },
    [responsive.reducedMotion]: { selectors: { "&[open]": { animation: "none" } } },
  },
});

export const grabber = style({
  display: "none",
  justifySelf: "center",
  width: size[10],
  height: size[1],
  borderRadius: radius.full,
  background: tint(color.text, 22),
  "@media": {
    [responsive.compact]: { display: "block" },
  },
});

export const closeButton = style({
  "@media": {
    [responsive.compact]: { display: "none" },
  },
});
const spin = keyframes({ from: { rotate: "0deg" }, to: { rotate: "360deg" } });
export const bar = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: space[1],
  paddingInlineStart: space[1.5],
  fontSize: font.size.sm,
});
export const barActions = style({
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  flexShrink: 0,
});
export const list = style({
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "grid",
  alignContent: "start",
  gap: stroke[2],
  minHeight: 0,
  overflowY: "auto",
  overscrollBehavior: "contain",
  scrollbarWidth: "none",
  selectors: { "&::-webkit-scrollbar": { display: "none" } },
});
export const item = style({ display: "flex", alignItems: "center", gap: space[1] });
export const row = style({
  flex: 1,
  minWidth: 0,
  width: "100%",
  minHeight: size[10],
  display: "flex",
  alignItems: "center",
  gap: space[1.5],
  padding: `${space[1.5]} ${space[2]}`,
  background: "transparent",
  color: color.text,
  border: 0,
  borderRadius: 0,
  textAlign: "start",
  font: "inherit",
  fontSize: font.size.sm,
  cursor: "pointer",
  transition: `color ${motion.duration.fast} ${motion.ease.standard}, opacity ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&:enabled:hover, &:focus-visible": { opacity: 0.75, outline: "none" },
    "&:disabled": { opacity: 0.5, cursor: "default" },
  },
});
export const providerIcon = style({
  width: iconSize.md,
  height: iconSize.md,
});
export const chevron = style({
  flex: "none",
  width: size[4.5],
  height: size[4.5],
  color: color.textMuted,
});
export const name = style({ flex: 1, minWidth: 0, overflowWrap: "anywhere" });
export const note = style({
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.normal,
  margin: 0,
  padding: space[2],
});
export const crumbs = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  minWidth: 0,
});
export const crumbIcon = style({ width: iconSize.md, height: iconSize.md, color: color.text, marginInlineEnd: space[1] });
export const crumbArrow = style({ flex: "none", width: size[4.5], height: size[4.5], color: color.textMuted });
export const crumb = style({
  minWidth: 0,
  padding: 0,
  background: "transparent",
  border: 0,
  font: "inherit",
  color: color.textMuted,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  cursor: "pointer",
  selectors: {
    "&:enabled:hover": { color: color.text },
    "&:disabled": { color: color.text, cursor: "default", fontWeight: font.weight.semibold },
  },
});
globalStyle(`${sheet} ${crumb}`, { background: "transparent", padding: 0, borderRadius: 0 });
export const icon = style({
  flex: "none",
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  padding: 0,
  background: "transparent",
  color: color.textMuted,
  border: 0,
  borderRadius: 0,
  cursor: "pointer",
  selectors: {
    "&:enabled:hover, &:focus-visible": { color: color.text, outline: "none" },
  },
});
globalStyle(`${icon} svg`, { width: size[4.5], height: size[4.5] });
globalStyle(`${icon}[data-busy=yes] svg`, {
  animation: `${spin} ${motion.duration.loop} linear infinite`,
  "@media": { [responsive.reducedMotion]: { animation: "none" } },
});
/** The one input under the panes, with what it offers and what went wrong above it. */
export const entry = style({ display: "grid", gap: space[1] });
globalStyle(`${sheet} ${entry} input`, {
  width: "100%",
  minHeight: size[10],
  padding: `${space[1.5]} ${space[2.5]}`,
  background: "transparent",
  color: color.text,
  border: 0,
  borderRadius: radius.lg,
  font: "inherit",
  fontSize: font.size.sm,
  outline: "none",
  transition: `background ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`${sheet} ${entry} input::placeholder`, { color: color.textMuted });
globalStyle(`${sheet} ${entry} input:is(:hover, :focus, :focus-visible)`, {
  background: tint(color.text, 5),
  border: 0,
  outline: "none",
});
globalStyle(`${entry} [role=alert]`, {
  color: color.danger,
  fontSize: font.size.xs,
  paddingInline: space[2],
});
// Under the dialog so the workspace's button primitive (rounded, its own padding) gives way: rows stay flat.
globalStyle(`${sheet} ${row}, ${sheet} ${icon}`, { background: "transparent", border: 0, outline: "none" });
globalStyle(`${sheet} ${row}`, {
  borderRadius: radius.lg,
  padding: `${space[1.5]} ${space[2.5]}`,
  fontWeight: font.weight.normal,
});
globalStyle(`${sheet} ${row}:enabled:hover`, { background: tint(color.text, 5), opacity: 1 });
globalStyle(`${sheet} ${row}:focus-visible`, { background: tint(color.text, 5), outline: "none", opacity: 1 });
// What is chosen reads bold with a subtle flat highlight.
globalStyle(`${sheet} ${row}:is([aria-current=true],[data-focused])`, {
  background: color.selected,
  color: color.text,
  fontWeight: font.weight.semibold,
});
globalStyle(`${sheet} ${icon}`, { borderRadius: radius.full, padding: 0 });
globalStyle(`${sheet} ${icon}:is(:hover, :focus-visible):enabled`, { background: tint(color.text, 6), outline: "none" });

const slide = `${motion.duration.fast} ${motion.ease.out}`;
const enter = keyframes({ from: { opacity: 0, translate: "24px 0" }, to: { opacity: 1, translate: "none" } });
/** Two of the three panes show at a time, and the track slides by one pane; with room, all three show. */
export const viewport = style({ overflow: "clip", minHeight: 0, display: "grid" });
export const track = style({
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0,1fr))",
  width: "150%",
  minHeight: 0,
  transition: `translate ${slide}`,
  selectors: {
    "&[data-stage=all]": { width: "100%" },
    "&[data-stage=efforts]": { translate: "-33.3333% 0" },
    // Settings: providers take more of the width, each with its switch, and push the models over.
    "&[data-stage=settings]": { gridTemplateColumns: "minmax(0,11fr) minmax(0,9fr)", width: "100%" },
  },
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});
export const pane = style({
  display: "grid",
  minWidth: 0,
  minHeight: 0,
  paddingInline: space[1],
});
// Dividers sit only between panes in view, so none shows at the viewport's edge.
globalStyle(`${track}:not([data-stage=efforts]) > ${pane}:nth-child(2), ${track}:is([data-stage=efforts], [data-stage=all]) > ${pane}:nth-child(3)`, {
  borderInlineStart: `${stroke[1]} solid ${color.line}`,
});
globalStyle(`${track}[data-stage=settings] > ${pane}:nth-child(3)`, { display: "none" });
// A provider's models come in from the right as it is picked.
globalStyle(`${pane} [data-enter]`, {
  animation: `${enter} ${slide}`,
  "@media": { [responsive.reducedMotion]: { animation: "none" } },
});

/** When a provider was last updated, after its name. */
export const updated = style({
  flex: "0 1 auto",
  maxWidth: "55%",
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.normal,
});
/** A provider's install or update, on its row. */
export const install = style({ flex: "none", font: "inherit", fontSize: font.size.xs, cursor: "pointer", selectors: { "&:disabled": { opacity: 0.5, cursor: "default" } } });
globalStyle(`${sheet} ${install}`, {
  padding: `${space[1]} ${space[2]}`,
  border: 0,
  borderRadius: radius.full,
  background: tint(color.text, 6),
  color: color.text,
  fontWeight: font.weight.normal,
});
globalStyle(`${sheet} ${install}:is(:hover, :focus-visible):enabled`, { background: tint(color.text, 12), outline: "none" });
/** A row's switch in settings mode. */
export const toggle = style({
  flex: "none",
  display: "flex",
  alignItems: "center",
  width: size[8],
  height: size[4.5],
  padding: space[0.5],
  border: 0,
  cursor: "pointer",
  selectors: { "&[aria-checked=true]": { justifyContent: "end" }, "&:disabled": { opacity: 0.5, cursor: "default" } },
});
// Under the dialog for the same reason as the rows: the workspace's button primitive gives way.
globalStyle(`${sheet} ${toggle}`, { padding: space[0.5], borderRadius: radius.full, background: tint(color.text, 15) });
globalStyle(`${sheet} ${toggle}[aria-checked=true]`, { background: color.accent });
globalStyle(`${toggle} span`, { width: size[3.5], height: size[3.5], borderRadius: radius.full, background: color.surface });
globalStyle(`${sheet} span${row}`, { cursor: "default" });
globalStyle(`${sheet} ${row}[data-off]`, { opacity: 0.5 });
globalStyle(`${sheet} ${icon}[aria-pressed=true]`, { color: color.text, background: tint(color.text, 6) });
/** A marked row (a pointed-out leaf, or a model with one) has its name in the accent colour. */
globalStyle(`${sheet} ${row}[data-marked] ${name}`, { color: color.accent });
/** The space under the panes a caller fills (`footer`). */
export const foot = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: space[1.5],
  paddingTop: space[2],
  borderTop: `${stroke[1]} solid ${color.line}`,
  fontSize: font.size.sm,
});
/** A leaf's checkbox in check mode. */
export const box = style({
  flex: "none",
  display: "grid",
  placeItems: "center",
  width: size[3.5],
  height: size[3.5],
  borderRadius: radius.sm,
  border: `${stroke[1]} solid ${color.border}`,
  color: color.bg,
  selectors: { "[aria-checked=true] &": { background: color.accent, borderColor: color.accent } },
});
globalStyle(`${row}:not([role=checkbox]) ${box}`, { display: "none" });
globalStyle(`${box} svg`, { width: "100%", height: "100%", strokeWidth: 3 });
globalStyle(`${box}:not([aria-checked=true] *) svg`, { visibility: "hidden" });
