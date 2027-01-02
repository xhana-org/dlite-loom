import { createGlobalVar, globalStyle, style } from "@vanilla-extract/css";
import { homeInset } from "../../shared/platform/visibleArea";
import { responsive } from "../../shared/tokens/responsive";
import { neutral, vars } from "../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, shadow, size, space, stroke, zIndex } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const compact = responsive.compact;
/** The line between the chat and the panes: plain enough to sit back, strong enough to see. */
const divider = color.border;

// Every box sits in the stage by its own `inset`, set from the arrangement (SessionStage.tsx). No box
// changes its parent or order when it moves, so a frame in it is not loaded again.
//
// Compact: three pages. The chat with the panes above and below it, the right column, and the preview
// over both. `data-page` says whose page a box is on.

/** How far the pages have gone. A length: a box narrower than its page goes as far as the page. */
const pageShift = createGlobalVar("page-shift", { syntax: "<length>", inherits: false, initialValue: "0px" });
const slide = `transform ${motion.duration.base} ${motion.ease.out}`;

export const stage = style({
  position: "relative",
  height: "100%",
  minWidth: 0,
  overflow: "clip",
  selectors: { "&[data-resizing]": { userSelect: "none" } },
});
// A frame under the pointer would take the drag's moves.
globalStyle(`${stage}[data-resizing] iframe`, { pointerEvents: "none" });

export const box = style({
  position: "absolute",
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  selectors: {
    "&[hidden]": { display: "none" },
    // Under the preview: out of sight, its plugins still running.
    "&[data-covered]:not([data-afloat])": { visibility: "hidden" },
    "&[data-page=preview]": { borderLeft: `${stroke[1]} solid ${divider}` },
  },
  "@media": {
    [responsive.mediumUp]: {
      transition: `right ${motion.duration.base} ${motion.ease.out}`,
      selectors: {
        [`${stage}[data-resizing] > &`]: { transition: "none" },
        "&[data-page=preview]": {
          zIndex: zIndex.raised,
          transform: "translateX(100%)",
          visibility: "hidden",
          pointerEvents: "none",
          transition: `${slide}, visibility ${motion.duration.base}`,
        },
        "&[data-page=preview][data-open]": {
          transform: "translateX(0)",
          visibility: "visible",
          pointerEvents: "auto",
          boxShadow: shadow.float,
        },
      },
    },
    [compact]: {
      contain: "layout style paint",
      transition: `${slide}, visibility ${motion.duration.base}`,
      selectors: {
        [`${stage}[data-preview] > &[data-page=chat]`]: { transform: "translateX(-100vw)" },
        [`${stage}[data-column] > &[data-page=chat]`]: { transform: "translateY(-100dvh)" },
        "&:is([data-page=column], [data-page=preview])": {
          zIndex: zIndex.drawer, visibility: "hidden", background: color.bg,
        },
        "&[data-page=column]": { transform: "translateY(100dvh)" },
        "&[data-page=preview]": {
          position: "fixed",
          borderLeft: "none",
          paddingTop: "env(safe-area-inset-top)",
          paddingBottom: homeInset,
          transform: "translateX(100%)",
        },
        [`${stage}[data-column] > &[data-page=column]`]: { transform: "none", visibility: "visible" },
        [`${stage} > &[data-page][data-sliding=vertical]`]: {
          transform: `translateY(${pageShift})`, visibility: "visible", transition: "none", willChange: "transform",
        },
        [`${stage}[data-preview] > &[data-page=preview]`]: { transform: "none", visibility: "visible" },
        [`${stage} > &[data-page=chat][data-sliding=horizontal]`]: {
          transform: `translateX(${pageShift})`, transition: "none", willChange: "transform",
        },
        [`${stage} > &[data-page=preview][data-sliding]`]: {
          visibility: "visible", transform: `translateX(calc(100% + ${pageShift}))`, transition: "none", willChange: "transform",
        },
      },
    },
    [responsive.reducedMotion]: {
      transition: "none",
      selectors: { "&[data-page=preview]": { transition: "none" } },
    },
  },
});

/** A session's own content fills the chat's box. */
export const chat = style({ flex: 1, minHeight: 0, minWidth: 0 });

export const resizeHandle = style({
  position: "absolute",
  insetBlock: 0,
  zIndex: zIndex.raised,
  width: size[2],
  transform: "translateX(50%)",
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
globalStyle(`${resizeHandle}:is(:hover, :focus-visible, [data-resizing])::before`, { background: neutral.muted });

/** Compact, on the session: placed and sized as the drawer button on the other side (MainShell drawerTrigger). */
export const badge = style({ position: "absolute", top: space[2.5], right: space[2.5], zIndex: zIndex.above });

/** Desktop: a tall, docked edge handle on the stage's right edge (or the preview's left edge when open). */
export const reopen = style({});
globalStyle(`button.${reopen}${reopen}`, {
  position: "absolute",
  top: "50%",
  right: 0,
  transform: "translateY(-50%)",
  zIndex: zIndex.above,
  display: "inline-flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1],
  width: size[4.5],
  height: "50%",
  minHeight: "120px",
  padding: 0,
  marginLeft: 10,
  whiteSpace: "nowrap",
  border: "none",
  borderRadius: `${radius.lg} 0 0 ${radius.lg}`,
  background: "transparent",
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  fontVariantNumeric: "tabular-nums",
  boxShadow: "none",
  cursor: "pointer",
  transition: `right ${motion.duration.base} ${motion.ease.out}, color ${ease}`,
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});
globalStyle(`button.${reopen}${reopen}::before`, {
  content: '""',
  position: "absolute",
  inset: 0,
  zIndex: -1,
  border: `${stroke[1]} solid ${color.border}`,
  borderRight: "none",
  borderRadius: `${radius.lg} 0 0 ${radius.lg}`,
  background: color.raised,
  boxShadow: shadow.float,
  pointerEvents: "none",
  transition: `background ${ease}, opacity ${ease}`,
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});
globalStyle(`button.${reopen}${reopen}[data-open]::before`, {
  opacity: 0,
  transition: `background ${ease}, opacity 1s ${motion.ease.standard} 2s`,
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});
globalStyle(`button.${reopen}${reopen}[data-open]:is(:hover, :focus-visible)::before`, {
  opacity: 1,
  transition: `background ${ease}, opacity ${ease}`,
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});
globalStyle(`${stage}[data-resizing] > button.${reopen}${reopen}`, { transition: "none" });
globalStyle(`button.${reopen}${reopen}:hover`, { background: "transparent", color: color.text });
globalStyle(`button.${reopen}${reopen}:hover::before`, { background: color.hover });
globalStyle(`button.${reopen}${reopen}[aria-label] > svg.lucide`, {
  width: icon.md,
  height: icon.md,
  flexShrink: 0,
  transition: `transform ${motion.duration.base} ${motion.ease.out}`,
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});
globalStyle(`button.${reopen}${reopen}[data-open] > svg.lucide`, { transform: "rotate(180deg)" });
