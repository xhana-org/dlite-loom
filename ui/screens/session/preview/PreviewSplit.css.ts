import { createGlobalVar, globalStyle, style } from "@vanilla-extract/css";
import { mix, tint } from "../../../shared/tokens/color";
import { responsive } from "../../../shared/tokens/responsive";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, shadow, size, space, stroke, zIndex } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const compact = responsive.compact;
/** The shown tab and the toolbar under it share this, so the tab reads as part of the page. */
const page = mix(color.surface, 45, color.bg);
/** The line between the session and the pane: plain enough to sit back, strong enough to see. */
const divider = tint(color.text, 22);
/** The strip behind the tabs: a step darker than the page, lighter than the session beside it. */
const strip = mix(color.surface, 22, color.bg);

/** The pane's share of the split's width, set from the saved share (PreviewSplit.tsx). */
export const shareVar = "--preview-share";

const pageShift = createGlobalVar("page-shift", { syntax: "<percentage>", inherits: false, initialValue: "0%" });
const slide = `transform ${motion.duration.base} ${motion.ease.out}`;

export const split = style({
  position: "relative",
  display: "flex",
  height: "100%",
  minWidth: 0,
  "@media": { [compact]: { overflow: "clip" } },
  selectors: { "&[data-resizing]": { cursor: "col-resize", userSelect: "none" } },
});
// A frame under the pointer (PDF) would take the drag's moves.
globalStyle(`${split}[data-resizing] iframe`, { pointerEvents: "none" });

export const main = style({
  "@media": {
    [compact]: {
      position: "relative",
      transition: slide,
      selectors: {
        [`${split}[data-preview] > &`]: { transform: "translateX(-100%)" },
        [`${split}[data-sliding] > &`]: { transform: `translateX(${pageShift})`, transition: "none" },
      },
    },
    [responsive.reducedMotion]: { transition: "none" },
  },
  flex: "1 1 0",
  minWidth: 0,
  height: "100%",
});

export const pane = style({
  flex: `0 0 var(${shareVar})`,
  minWidth: 0,
  height: "100%",
  display: "flex",
  flexDirection: "column",
  borderLeft: `${stroke[1]} solid ${divider}`,
  // The previews' own ground, so the header card floats on the content rather than on a band.
  background: color.bg,
  "@media": {
    [compact]: {
      position: "fixed",
      inset: 0,
      zIndex: zIndex.drawer,
      height: "auto",
      borderLeft: "none",
      transform: "translateX(100%)",
      visibility: "hidden",
      transition: `${slide}, visibility ${motion.duration.base}`,
      selectors: {
        [`${split}[data-preview] > &`]: { visibility: "visible", transform: "translateX(0)" },
        [`${split}[data-sliding] > &`]: {
          visibility: "visible", transform: `translateX(calc(100% + ${pageShift}))`, transition: "none",
        },
      },
    },
    [responsive.reducedMotion]: {
      transition: "none",
    },
  },
});

export const resizeHandle = style({
  position: "relative",
  zIndex: zIndex.above,
  flex: `0 0 ${size[2]}`,
  width: size[2],
  marginInline: `calc(${size[2]} / -2)`,
  touchAction: "none",
  userSelect: "none",
});
globalStyle(`button.${resizeHandle}${resizeHandle}`, {
  padding: 0,
  border: "none",
  borderRadius: 0,
  background: "transparent",
  cursor: "col-resize",
  outline: "none",
});
globalStyle(`${resizeHandle}::before`, {
  content: '""',
  position: "absolute",
  insetBlock: 0,
  left: "50%",
  width: stroke[2],
  transform: "translateX(-50%)",
  background: "transparent",
  transition: `background ${ease}`,
});
globalStyle(`${resizeHandle}:is(:hover, :focus-visible, [data-resizing])::before`, {
  background: neutral.muted,
});

/** The address bar and the tabs in one rounded card (desktop); compact keeps a plain bar. */
export const chrome = style({
  position: "relative",
  display: "flex",
  flexDirection: "column",
  gap: space[1.5],
  flexShrink: 0,
  margin: space[2],
  padding: space[1.5],
  borderRadius: radius["3xl"],
  border: `${stroke[1]} solid ${tint(color.text, 8)}`,
  background: strip,
  boxShadow: shadow.float,
  "@media": {
    [compact]: {
      gap: 0,
      margin: 0,
      padding: 0,
      borderRadius: 0,
      border: "none",
      borderBottom: `${stroke[1]} solid ${tint(color.text, 8)}`,
      background: "transparent",
      boxShadow: "none",
    },
  },
});

export const tabStrip = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  flexShrink: 0,
});

export const back = style({});
globalStyle(`button.${back}${back}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[10],
  height: size[10],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.text,
});

/** Folder and back: the toolbar's two ends, drawn as heavy as the tab count beside them. */
export const strong = style({});
// Outranks the button's own icon rule (tool, back), whichever comes later.
globalStyle(`button.${strong}${strong}${strong}[aria-label] > svg.lucide`, { width: icon.lg, height: icon.lg, strokeWidth: 2.75, color: color.text });

export const tabs = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  flex: 1,
  minWidth: 0,
  overflowX: "auto",
  scrollbarWidth: "none",
});

export const tab = style({
  position: "relative",
  display: "flex",
  alignItems: "center",
  flex: "0 1 13rem",
  minWidth: "6.5rem",
  height: size[8],
  borderRadius: radius.full,
  color: mix(color.text, 70, color.textMuted),
  transition: `background ${ease}, color ${ease}`,
  selectors: {
    "&:hover:not([data-active])": { background: tint(color.text, 7) },
    "&[data-active]": { background: tint(color.text, 12), color: color.text },
  },
});

globalStyle(`${tabs} > ${tab}[data-dragging]`, {
  background: color.surface,
  outlineOffset: `calc(-1 * ${stroke[1]})`,
});

export const tabLabel = style({});
globalStyle(`button.${tabLabel}${tabLabel}`, {
  display: "flex",
  alignItems: "center",
  gap: space[1.5],
  flex: 1,
  minWidth: 0,
  height: "100%",
  padding: `0 ${space[1]} 0 ${space[3]}`,
  border: "none",
  borderRadius: 0,
  background: "transparent",
  color: "inherit",
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
});
globalStyle(`button.${tabLabel}${tabLabel} > svg.lucide`, { width: icon.sm, height: icon.sm, flexShrink: 0 });
globalStyle(`button.${tabLabel}${tabLabel} > span`, {
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

/** Right-aligned bookmark trigger outside the scrolling tabs, vertically centered under `fold`. */
export const bookmarkBtn = style({});
globalStyle(`button.${bookmarkBtn}${bookmarkBtn}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[8],
  height: size[8],
  marginRight: `calc((${size[10]} - ${size[8]}) / 2)`,
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${bookmarkBtn}${bookmarkBtn}:hover`, { background: tint(color.text, 10), color: color.text });
globalStyle(`button.${bookmarkBtn}${bookmarkBtn}[aria-label] > svg.lucide`, { width: icon.md, height: icon.md });
globalStyle(`button.${bookmarkBtn}${bookmarkBtn}[data-on] > svg.lucide`, { color: color.accent, fill: "currentColor" });

export const tabClose = style({});
globalStyle(`button.${tabClose}${tabClose}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[5.5],
  height: size[5.5],
  marginRight: space[1.5],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: "inherit",
  cursor: "pointer",
});
globalStyle(`button.${tabClose}${tabClose}:hover`, { background: tint(color.text, 12) });
globalStyle(`button.${tabClose}${tabClose}[aria-label] > svg.lucide`, { width: icon.sm, height: icon.sm });

/** Runs or stops a plugin's collector, where the tab's icon would be. */
export const collector = style({});
globalStyle(`button.${collector}${collector}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[5.5],
  height: size[5.5],
  marginLeft: space[1.5],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: "inherit",
  cursor: "pointer",
});
globalStyle(`button.${collector}${collector}:hover`, { background: tint(color.text, 12) });
globalStyle(`button.${collector}${collector}[aria-label] > svg.lucide`, { width: icon.sm, height: icon.sm, fill: "currentColor" });
globalStyle(`button.${collector}${collector}[data-running]`, { color: color.accent });
globalStyle(`button.${collector}${collector} + button.${tabLabel}${tabLabel}`, { paddingLeft: space[1] });

export const newTab = style({});
globalStyle(`button.${newTab}${newTab}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  alignSelf: "center",
  width: size[7],
  height: size[7],
  marginInline: space[1],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
});
globalStyle(`button.${newTab}${newTab}:hover`, { background: tint(color.text, 10), color: color.text });
globalStyle(`button.${newTab}${newTab}[aria-label] > svg.lucide`, { width: icon.md, height: icon.md });

export const toolbar = style({
  display: "flex",
  alignItems: "center",
  gap: space[1.5],
  flexShrink: 0,
  // Compact: every item is the address pill's height (size[10]), with even margins. space[3.5] puts
  // the back button's centre on the session's tab-count button (size[12] at space[2.5]).
  "@media": { [compact]: { padding: space[3.5], gap: space[1] } },
});

/** The address field and its tools in one pill. */
export const addressBar = style({
  flex: 1,
  minWidth: 0,
  display: "flex",
  alignItems: "center",
  gap: space[1],
  height: size[10],
  // The tool chip sits inset by the same space[1] above, below and to the right.
  padding: `${space[1]} ${space[1]} ${space[1]} ${space[3]}`,
  border: `${stroke[1]} solid ${tint(color.text, 10)}`,
  borderRadius: radius.full,
  background: color.bg,
  transition: `border-color ${ease}`,
  selectors: {
    "&:focus-within": { borderColor: color.line },
    "&[data-invalid]": { borderColor: color.danger },
  },
});

export const addressIcon = style({ width: icon.md, height: icon.md, flexShrink: 0, color: color.textMuted });

export const address = style({});
globalStyle(`input.${address}${address}`, {
  flex: 1,
  minWidth: 0,
  height: "100%",
  padding: 0,
  border: "none",
  borderRadius: 0,
  background: "transparent",
  color: color.text,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  lineHeight: 1.1,
  outline: "none",
});

/** The pill's own tools, grouped in a lighter inner pill. */
export const addressTools = style({
  display: "flex",
  alignItems: "center",
  flexShrink: 0,
  alignSelf: "stretch",
  paddingInline: stroke[2],
  borderRadius: radius.full,
  background: tint(color.text, 6),
});

export const addressTool = style({});
globalStyle(`button.${addressTool}${addressTool}`, {
  display: "grid",
  placeItems: "center",
  width: size[7],
  height: "100%",
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
});
globalStyle(`button.${addressTool}${addressTool}:hover:enabled`, { background: tint(color.text, 8), color: color.text });
globalStyle(`button.${addressTool}${addressTool}:disabled`, { opacity: 0.35, cursor: "default" });
globalStyle(`button.${addressTool}${addressTool}[aria-label] > svg.lucide`, { width: icon.md, height: icon.md });
// Compact: no room for history steps; ↑ and reload stay.
globalStyle(`button.${addressTool}${addressTool}[data-history]`, { "@media": { [compact]: { display: "none" } } });

export const addressDivider = style({
  width: stroke[1],
  height: size[4.5],
  marginInline: space[0.5],
  background: tint(color.text, 14),
  selectors: { "&[data-history]": { "@media": { [compact]: { display: "none" } } } },
});

export const tool = style({});
globalStyle(`button.${tool}${tool}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[10],
  height: size[10],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
});
globalStyle(`button.${tool}${tool}:hover:enabled`, { background: tint(color.text, 8), color: color.text });
globalStyle(`button.${tool}${tool}:disabled`, { opacity: 0.35, cursor: "default" });
globalStyle(`button.${tool}${tool}[aria-label] > svg.lucide`, { width: icon.md, height: icon.md });

/** The tab count, as a browser shows it: on the session (badge) and in the pane's toolbar. */
export const count = style({});
globalStyle(`button.${count}${count}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[12],
  height: size[12],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.text,
  cursor: "pointer",
});
globalStyle(`button.${count}${count} > span`, {
  display: "grid",
  placeItems: "center",
  minWidth: size[6.5],
  height: size[6.5],
  paddingInline: space[0.5],
  border: `${stroke[2]} solid currentColor`,
  borderRadius: radius.md,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  lineHeight: 1,
  fontVariantNumeric: "tabular-nums",
});

globalStyle(`${toolbar} button.${count}`, { width: size[10], height: size[10] });

/** Compact, on the session: placed and sized as the drawer button on the other side (MainShell drawerTrigger). */
export const badge = style({});
globalStyle(`button.${count}.${badge}`, {
  position: "absolute",
  top: space[2.5],
  right: space[2.5],
  zIndex: zIndex.above,
});

/** A blank tab, until an address is entered; also a file with no preview. */
export const blank = style({
  flex: 1,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1.5],
  margin: 0,
  padding: space[4],
  color: color.textMuted,
  fontSize: font.size.sm,
  textAlign: "center",
});

/** Compact: the open tabs as cards over the session. */
export const switcher = style({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.drawer,
  display: "flex",
  flexDirection: "column",
  background: page,
});

export const switcherBar = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  padding: space[3.5],
  paddingLeft: space[4],
  borderBottom: `${stroke[1]} solid ${tint(color.text, 8)}`,
});
globalStyle(`${switcherBar} > strong`, { flex: 1, fontSize: font.size.sm, color: color.text });

export const cards = style({
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  margin: 0,
  padding: space[3],
  listStyle: "none",
  display: "flex",
  flexDirection: "column",
  gap: space[2],
});

export const card = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  paddingRight: space[1.5],
  borderRadius: radius.xl,
  border: `${stroke[1]} solid ${tint(color.text, 10)}`,
  background: color.bg,
  selectors: { "&[data-active]": { borderColor: color.accent } },
});

export const cardOpen = style({});
globalStyle(`button.${cardOpen}${cardOpen}`, {
  flex: 1,
  minWidth: 0,
  display: "flex",
  alignItems: "center",
  gap: space[3],
  minHeight: size[12],
  padding: `${space[2.5]} ${space[3]}`,
  border: "none",
  borderRadius: radius.xl,
  background: "transparent",
  color: color.text,
  textAlign: "left",
  cursor: "pointer",
});
globalStyle(`button.${cardOpen}${cardOpen} > svg.lucide`, { width: icon.md, height: icon.md, flexShrink: 0, color: color.textMuted });

export const cardText = style({ display: "flex", flexDirection: "column", minWidth: 0, gap: space[0.5] });
globalStyle(`${cardText} > *`, { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
globalStyle(`${cardText} > strong`, { fontSize: font.size.sm, fontWeight: font.weight.medium });
globalStyle(`${cardText} > small`, { fontSize: font.size.xs, color: color.textMuted, fontFamily: font.family.mono });
globalStyle(`${blank} > strong`, { color: color.text, fontSize: font.size.base, fontWeight: font.weight.semibold });

export const noneIcon = style({ width: size[10], height: size[10], color: color.textMuted, strokeWidth: 1.5 });

/** Desktop: folds the pane away; a circle at the toolbar's right end, matching the folded button's base shape. */
const foldOffset = `calc(${space[2]} + ${space[1.5]} + ${stroke[1]})`;

export const fold = style({});
globalStyle(`button.${fold}${fold}`, {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  width: size[10],
  height: size[10],
  padding: 0,
  border: `${stroke[1]} solid ${tint(color.text, 10)}`,
  borderRadius: radius.full,
  background: color.bg,
  color: color.text,
  cursor: "pointer",
  transition: `background ${ease}`,
});
globalStyle(`button.${fold}${fold}:hover`, { background: tint(color.text, 8) });
globalStyle(`button.${fold}${fold}[aria-label] > svg.lucide`, { width: icon.md, height: icon.md });

/** Desktop, while folded: anchored at `fold`'s exact spot, a circle by default (fits 1-digit count) and expanding leftward for 2+ digits. */
export const reopen = style({});
globalStyle(`button.${reopen}${reopen}`, {
  position: "absolute",
  top: foldOffset,
  right: foldOffset,
  zIndex: zIndex.above,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 0,
  minWidth: size[10],
  height: size[10],
  padding: 0,
  overflow: "hidden",
  whiteSpace: "nowrap",
  border: `${stroke[1]} solid ${tint(color.text, 10)}`,
  borderRadius: radius.full,
  background: color.raised,
  color: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  fontVariantNumeric: "tabular-nums",
  boxShadow: shadow.float,
  cursor: "pointer",
  transition: `background ${ease}`,
});
globalStyle(`button.${reopen}${reopen}[data-count]`, { padding: `0 ${space[1.5]}` });
globalStyle(`button.${reopen}${reopen}[data-count] > svg.lucide`, { marginLeft: "-3px", marginRight: "-2px" });
globalStyle(`button.${reopen}${reopen}:hover`, { background: tint(color.text, 10) });
globalStyle(`button.${reopen}${reopen}[aria-label] > svg.lucide`, { width: icon.md, height: icon.md, flexShrink: 0 });
