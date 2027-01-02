import { globalStyle, style } from "@vanilla-extract/css";
import { mix, tint } from "../../../shared/tokens/color";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, size, space, stroke, zIndex } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const compact = responsive.compact;
/** The shown tab and the toolbar under it share this, so the tab reads as part of the page. */
const page = mix(color.surface, 45, color.bg);

/** The preview's own ground, so the header card floats on the content rather than on a band. */
export const pane = style({
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  background: color.bg,
});

/** The address bar and the tabs in a flat header strip above the preview body. */
export const chrome = style({
  position: "relative",
  display: "flex",
  flexDirection: "column",
  gap: space[1.5],
  flexShrink: 0,
  padding: `${space[1.5]} ${space[2.5]}`,
  borderBottom: `${stroke[1]} solid ${color.border}`,
  background: "transparent",
  "@media": {
    [compact]: {
      gap: 0,
      padding: 0,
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

/** Compact: home and back at the toolbar's ends, drawn as heavy as the tab count beside them. */
export const strong = style({});
// Outranks the button's own icon rule (tool, back), whichever comes later.
globalStyle(`button.${strong}${strong}${strong}[aria-label] > svg.lucide`, {
  "@media": {
    [compact]: { width: icon.lg, height: icon.lg, strokeWidth: 2.75, color: color.text },
  },
});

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

globalStyle(`${tab}${tab}[data-dragging]`, {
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

/** Star button beside a tab's close button: pins/unpins that tab on the home screen. */
export const tabStar = style({});
globalStyle(`button.${tabStar}${tabStar}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[5.5],
  height: size[5.5],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: "inherit",
  cursor: "pointer",
});
globalStyle(`button.${tabStar}${tabStar}:hover`, { background: tint(color.text, 12) });
globalStyle(`button.${tabStar}${tabStar}[aria-label] > svg.lucide`, { width: icon.sm, height: icon.sm });
globalStyle(`button.${tabStar}${tabStar}[data-on] > svg.lucide`, { color: color.accent, fill: "currentColor" });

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
  padding: `${space[0.5]} ${space[0.5]} ${space[0.5]} ${space[4]}`,
  border: `${stroke[1]} solid transparent`,
  borderRadius: radius.full,
  background: color.surface,
  transition: `border-color ${ease}`,
  selectors: {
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
  background: tint(color.bg, 70),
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
globalStyle(`button.${tool}${tool}[data-on] > svg.lucide`, { color: color.accent, fill: "currentColor" });

/** Compact: the open tabs as cards over the session. */
export const switcher = style({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.drawer,
  display: "flex",
  flexDirection: "column",
  paddingTop: "env(safe-area-inset-top)",
  paddingBottom: "env(safe-area-inset-bottom)",
  background: page,
});

export const switcherBar = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  padding: space[3.5],
  paddingLeft: space[4],
  borderBottom: `${stroke[1]} solid ${color.border}`,
});
globalStyle(`${switcherBar} > strong`, { flex: 1, fontSize: font.size.sm, color: color.text });

/** Brings back the tab closed last; the number is how many more times it can. */
export const undo = style({});
globalStyle(`button.${undo}${undo}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  flexShrink: 0,
  height: size[8],
  padding: `0 ${space[3]}`,
  border: "none",
  borderRadius: radius.full,
  background: tint(color.text, 8),
  color: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  fontVariantNumeric: "tabular-nums",
});
globalStyle(`button.${undo}${undo}[aria-label] > svg.lucide`, { width: icon.sm, height: icon.sm });

export const cards = style({
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  overflowX: "clip",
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
  border: `${stroke[1]} solid ${color.border}`,
  background: color.bg,
  // A sideways finger is the card's own: it slides out to the left (PreviewPane.tsx).
  touchAction: "pan-y",
  translate: "var(--swipe, 0px)",
  transition: `translate ${ease}`,
  selectors: {
    "&[data-active]": { borderColor: color.accent },
    "&[data-swiping]": { transition: "none", willChange: "translate" },
  },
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
/** Desktop: folds the pane away; a circle at the toolbar's right end, matching the folded button's base shape. */
export const fold = style({});
globalStyle(`button.${fold}${fold}`, {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  width: size[10],
  height: size[10],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${fold}${fold}:hover`, { background: tint(color.text, 8), color: color.text });
globalStyle(`button.${fold}${fold}[aria-label] > svg.lucide`, { width: icon.md, height: icon.md });

/** A plugin's button takes the tab icon's place, and its margins. */
globalStyle(`${tab} > [data-plugin-button]`, { marginLeft: space[1.5] });
globalStyle(`[data-plugin-button] + button.${tabLabel}${tabLabel}`, { paddingLeft: space[1] });

/** New-tab guide screen: tells what the address bar can open without creating an empty tab. */
export const guide = style({
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: space[6],
});

export const guideInner = style({
  width: "100%",
  maxWidth: vars.container.sm,
  display: "flex",
  flexDirection: "column",
  gap: space[4],
});

export const guideTitle = style({
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  color: color.textMuted,
  textAlign: "center",
});

export const guideList = style({
  margin: 0,
  padding: 0,
  listStyle: "none",
  display: "flex",
  flexDirection: "column",
  gap: space[2],
});

export const guideItem = style({});
globalStyle(`button.${guideItem}${guideItem}`, {
  width: "100%",
  display: "flex",
  alignItems: "center",
  gap: space[3],
  padding: `${space[2.5]} ${space[3]}`,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.xl,
  background: color.surface,
  color: color.text,
  textAlign: "left",
  cursor: "pointer",
  transition: `background ${ease}, border-color ${ease}`,
});
globalStyle(`button.${guideItem}${guideItem}:hover`, { background: color.hover, borderColor: tint(color.text, 24) });
globalStyle(`button.${guideItem}${guideItem} > svg.lucide`, { width: icon.md, height: icon.md, flexShrink: 0, color: color.textMuted });

export const guideText = style({ display: "flex", flexDirection: "column", minWidth: 0, gap: space[0.5] });
globalStyle(`${guideText} > strong`, { fontSize: font.size.sm, fontWeight: font.weight.medium, color: color.text });
globalStyle(`${guideText} > small`, { fontSize: font.size.xs, color: color.textMuted, fontFamily: font.family.mono });
