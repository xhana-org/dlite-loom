import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { breakpoint, responsive } from "../../../shared/tokens/responsive";
import { tint } from "../../../shared/tokens/color";
import { glassSurface } from "../../../shared/tokens/glass";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, stroke, space, size, zIndex, container } = vars;
const belowDesktop = `(width < ${breakpoint.expanded}px)`;
const chatPad = `clamp(${space[5]}, 4vw, ${space[14]})`;

export const chatPage = style({
  position: "absolute",
  inset: 0,
  isolation: "isolate",
  paddingInline: chatPad,
  // Horizontal drags stay with the page so the drawer can follow the finger.
  "@media": {
    [responsive.compact]: { touchAction: "pan-y pinch-zoom" },
    [belowDesktop]: { scrollbarWidth: "none" },
  },
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  selectors: {
    "&[data-centered]": {
      overflowY: "auto",
    },
  },
});
globalStyle(`${chatPage}::-webkit-scrollbar`, {
  "@media": { [belowDesktop]: { display: "none" } },
});

export const chatTitle = style({
  "@media": {
    [responsive.mediumUp]: {
      selectors: {
        [`${chatPage} &`]: {
          fontSize: `calc(${font.size.base} * 1.125)`,
          fontWeight: font.weight.bold,
        },
      },
    },
  },
});

export const feed = style({
  position: "relative",
  overflow: "auto",
  userSelect: "text",
  scrollbarGutter: "stable",
  flex: 1,
  minHeight: 0,
  overflowAnchor: "none",
  // At either end the drag stops here: iOS would pan the page with the keyboard up.
  overscrollBehaviorY: "contain",
  // What the dock covers is not in view: a selection dragged down scrolls before it gets under there.
  scrollPaddingBottom: "var(--dock-height, 0px)",
  width: `min(100%, ${container["4xl"]})`,
  minWidth: 0,
  marginInline: "auto",
  overflowX: "clip",
  contain: "layout style paint",
  // turnWindow.ts sizes the room under a raised prompt in `cqh`, so it follows the keyboard in the same layout.
  containerType: "size",
  padding: `${space[2]} 0 ${space[8]}`,
  lineHeight: 1.75,
  // Standard scrollbar props override ::-webkit-scrollbar in Chromium; reset so track margin works.
  scrollbarWidth: "auto",
  scrollbarColor: "auto",
  "@media": {
    [belowDesktop]: {
      scrollbarGutter: "auto",
      scrollbarWidth: "none",
    },
  },
});
globalStyle(`${feed}::-webkit-scrollbar`, {
  width: "6px",
  "@media": { [belowDesktop]: { display: "none" } },
});
globalStyle(`${feed}::-webkit-scrollbar-track`, {
  background: "transparent",
  marginBottom: "var(--dock-height, 0px)",
});
globalStyle(`${feed}::-webkit-scrollbar-thumb`, {
  background: tint(color.border, 20),
  borderRadius: radius.full,
});
globalStyle(`${feed}::-webkit-scrollbar-thumb:hover, ${feed}::-webkit-scrollbar-thumb:active`, {
  background: color.border,
});

/** Floating bottom overlay holding the status dock and composer so the feed scrolls seamlessly behind them. */
export const bottomDock = style({
  position: "absolute",
  insetInline: 0,
  bottom: 0,
  paddingInline: chatPad,
  zIndex: zIndex.above,
  display: "flex",
  flexDirection: "column",
  contain: "layout style",
  background: "transparent",
  pointerEvents: "none",
  selectors: {
    [`${chatPage}[data-preparing] &, ${chatPage}[data-centered] &`]: {
      display: "contents",
      pointerEvents: "auto",
    },
    "&[data-composer-hidden=yes]": {
      paddingBottom: space[2.5],
    },
  },
});

export const composerWrap = style({
  display: "contents",
  selectors: {
    [`${bottomDock}[data-composer-hidden=yes] > &`]: {
      display: "none",
    },
  },
});

/** The line just above the composer: the place for a pinned view, then the state. With nothing pinned it
 * takes no height and the state floats over the feed; ChatView.tsx sets it. */
export const statusDock = style({
  position: "relative",
  display: "flex",
  alignItems: "flex-end",
  gap: space[2],
  flexShrink: 0,
  width: `min(100%, ${container["4xl"]})`,
  marginInline: "auto",
  zIndex: zIndex.raised,
  // The pinned view lies under it, not in it.
  pointerEvents: "none",
});

/** The height of the state's chip; the pinned view beside it is centred on it (ComposerSlot.css.ts). */
export const stateChipHeight = size[7];

/** The session's state, floating at the feed's bottom-right corner. */
export const status = style({
  display: "flex",
  alignItems: "center",
  flexShrink: 0,
  gap: space[2],
  maxWidth: "100%",
  height: stateChipHeight,
  paddingInline: space[3],
  borderRadius: radius.full,
  ...glassSurface({ base: color.bg, alpha: 0.68, blur: vars.glass.blur.md, highlightAlpha: 8, shadow: false }),
  color: color.textMuted,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
  pointerEvents: "none",
});

globalStyle(`${status} > *`, { flexShrink: 0 });
globalStyle(`${status} > [data-tip]`, { flex: "0 1 auto", maxWidth: "32ch", pointerEvents: "auto" });
globalStyle(`${status} [role=status]`, { color: color.text });
globalStyle(`${status} [role=status]::before`, {
  content: '""',
  display: "inline-block",
  width: size[2],
  height: size[2],
  borderRadius: "50%",
  background: color.textMuted,
  marginRight: space[2],
});
globalStyle(`${status} [data-active=yes]::before`, {
  background: color.accent,
  boxShadow: `0 0 0 ${space[1]} ${tint(color.accent, 12)}`,
});

export const composerToggle = style({});
globalStyle(`button.${composerToggle}${composerToggle}`, {
  display: "inline-flex",
  alignItems: "center",
  flexShrink: 0,
  gap: space[1.5],
  height: stateChipHeight,
  padding: `0 ${space[3]}`,
  borderRadius: radius.full,
  ...glassSurface({ base: color.bg, alpha: 0.68, blur: vars.glass.blur.md, highlightAlpha: 8, shadow: false }),
  color: color.text,
  fontSize: font.size.xs,
  whiteSpace: "nowrap",
  cursor: "pointer",
  pointerEvents: "auto",
  transition: `background ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`button.${composerToggle}${composerToggle}:hover`, {
  background: color.hover,
});
globalStyle(`button.${composerToggle}${composerToggle} > svg.lucide`, {
  width: icon.sm,
  height: icon.sm,
  color: color.textMuted,
});
globalStyle(`button.${composerToggle}${composerToggle} [role=status]::before`, {
  content: '""',
  display: "inline-block",
  width: size[2],
  height: size[2],
  borderRadius: "50%",
  background: color.textMuted,
  marginRight: space[2],
});
globalStyle(`button.${composerToggle}${composerToggle} [data-active=yes]::before`, {
  background: color.accent,
  boxShadow: `0 0 0 ${space[1]} ${tint(color.accent, 12)}`,
});

/** One turn: a prompt and everything the agent did for it. */
export const turn = style({ position: "relative", zIndex: 0, display: "flow-root" });

const copyFlash = keyframes({
  "0%": { opacity: 0 },
  "12%": { opacity: 1 },
  "100%": { opacity: 0 },
});

/** Single continuous highlight frame drawn behind a selectable copy block (zero layout shift, zero seam). */
export const copyBox = style({
  position: "absolute",
  top: "var(--copy-top, 0px)",
  height: "var(--copy-height, 0px)",
  left: 0,
  right: 0,
  zIndex: -1,
  pointerEvents: "none",
  borderRadius: radius.md,
  border: `${stroke[1]} solid ${tint(color.border, 50)}`,
  transition: `background-color 120ms ease, border-color 120ms ease`,
  selectors: {
    "&[data-selected=yes]": {
      background: tint(color.accent, 5),
      borderColor: tint(color.accent, 30),
    },
    "&[data-flash=yes]": {
      background: tint(color.accent, 5),
      borderColor: tint(color.accent, 30),
      animation: `${copyFlash} 1500ms ease-out forwards`,
    },
  },
});

export const copyCheck = style({
  position: "absolute",
  top: space[1],
  right: space[1],
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: vars.icon.md,
  height: vars.icon.md,
  borderRadius: radius.full,
  background: tint(color.accent, 14),
  color: color.accent,
  pointerEvents: "none",
  userSelect: "none",
});
globalStyle(`${copyCheck} > svg`, { width: vars.icon.sm, height: vars.icon.sm, strokeWidth: 2.5 });

export const waiting = style({
  display: "flex",
  alignItems: "center",
  marginBlock: `${space[2]} ${space[4]}`,
  height: size[6.5],
});

export const queuedLabel = style({
  display: "block",
  fontSize: font.size.xs,
  color: color.textMuted,
});

/** Why the session cannot go on, and what to do about it. */
export const notice = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: space[2],
  marginBlock: space[3],
  padding: `${space[2.5]} ${space[3]}`,
  borderRadius: radius.xl,
  border: `${stroke[1]} solid ${tint(color.danger, 50)}`,
  background: tint(color.danger, 8),
  fontSize: font.size.sm,
});
globalStyle(`${notice} > span`, { flex: "1 1 20ch", overflowWrap: "anywhere" });
globalStyle(`${notice} button`, {
  padding: `${space[1]} ${space[3]}`,
  borderRadius: radius.full,
  border: `${stroke[1]} solid ${color.border}`,
  background: color.surface,
  color: color.text,
});

export const outgoing = style({
  selectors: { "&[data-queued]": { opacity: 0.7, borderStyle: "dashed" } },
  position: "relative",
  width: "fit-content",
  maxWidth: "94%",
  marginBlock: space[2.5],
  marginLeft: "auto",
  padding: `${space[3]} ${space[4]} ${space[3]}`,
  borderRadius: `${radius["2xl"]} ${radius.sm} ${radius["2xl"]} ${radius["2xl"]}`,
  background: color.selected,
  border: `${stroke[1]} solid ${tint(color.accent, 40)}`,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
});

export const delivery = style({
  display: "flex",
  justifyContent: "flex-end",
  alignItems: "center",
  gap: space[1],
  flexWrap: "wrap",
  fontSize: font.size.xs,
  marginBlockEnd: space[3],
});

globalStyle(delivery + " button", {
  background: "transparent",
  color: color.textMuted,
  borderRadius: radius.full,
  paddingInline: space[2],
  minHeight: size[8],
});

globalStyle(delivery + " button:enabled:hover", {
  background: color.selected,
  color: color.text,
});

globalStyle(delivery + " button:first-child:not(:only-child)", {
  color: color.accent,
});

