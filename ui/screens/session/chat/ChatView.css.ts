import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { responsive } from "../../../shared/tokens/responsive";
import { mix, tint } from "../../../shared/tokens/color";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, stroke, space, size, zIndex, container } = vars;

export const chatPage = style({
  position: "absolute",
  inset: 0,
  // Horizontal drags stay with the page so the drawer can follow the finger.
  "@media": { [responsive.compact]: { touchAction: "pan-y pinch-zoom" } },
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  selectors: {
    "&[data-centered]": {
      overflowY: "auto",
    },
  },
});

export const feed = style({
  position: "relative",
  inset: 0,
  overflow: "auto",
  userSelect: "text",
  scrollbarGutter: "stable",
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  overflowX: "clip",
  padding: `${space[2]} max(${space[1]}, (100% - ${container["4xl"]}) / 2) ${space[8]}`,
  lineHeight: 1.75,
});

/** Holds the status overlay just above the composer, taking no height of its own. */
export const statusDock = style({
  position: "relative",
  height: 0,
  width: `min(100%, ${container["4xl"]})`,
  marginInline: "auto",
  zIndex: zIndex.raised,
});

/** The session's state, floating at the feed's bottom-right corner. */
export const status = style({
  position: "absolute",
  right: 0,
  bottom: 0,
  display: "flex",
  alignItems: "center",
  gap: space[2],
  maxWidth: "100%",
  padding: `${space[1]} ${space[3]}`,
  borderRadius: radius.full,
  background: `rgb(from ${color.bg} r g b / .82)`,
  border: `${stroke[1]} solid ${color.line}`,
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

/** The session's title and agent. */
export const bar = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  width: `min(100%, ${container["4xl"]})`,
  margin: "0 auto",
  paddingBlock: space[2],
  fontSize: font.size.xs,
  color: color.textMuted,
  minWidth: 0,
});
globalStyle(`${bar} strong`, { color: color.text, fontSize: font.size.sm, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
/** One turn: a prompt and everything the agent did for it. */
/** A turn off screen skips style, layout and paint, standing at the size it last showed: a fold moving,
 * the split resizing or the drawer coming over the page reflows only the turns in view. Only where the
 * feed keeps its scroll anchored, so a turn taking its real size as it comes into view moves nothing. */
export const turn = style({
  position: "relative",
  zIndex: 0,
  display: "flow-root",
  "@supports": {
    "(overflow-anchor: auto)": { contentVisibility: "auto", containIntrinsicSize: "auto 320px" },
  },
});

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
  left: `calc(-1 * ${space[1]})`,
  right: `calc(-1 * ${space[1]})`,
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

/** Monochrome three-body prism orbit shown while waiting for the agent's reply.
 * Each prism uses a slightly different period (3.1s / 3.7s / 4.3s) so crossings drift organically. */
const orbitX = keyframes({
  "0%, 100%": { translate: "0.62em 0" },
  "50%": { translate: "-0.62em 0" },
});
const orbitY = keyframes({
  "0%, 100%": { translate: "0 0.24em" },
  "50%": { translate: "0 -0.24em" },
});
const prismDepth = keyframes({
  "0%, 100%": { scale: "0.68", opacity: 0.36 },
  "50%": { scale: "1.12", opacity: 1 },
});
const whip = "cubic-bezier(0.76, 0, 0.24, 1)";

export const waiting = style({
  display: "flex",
  alignItems: "center",
  marginBlock: `${space[2]} ${space[4]}`,
  height: size[6.5],
});

export const prismStage = style({
  position: "relative",
  width: "2em",
  height: "1.3em",
  fontSize: font.size.sm,
});

export const prismTrack = style({
  position: "absolute",
  left: "50%",
  top: "50%",
  willChange: "translate",
  animation: `${orbitX} 3.1s ${whip} infinite`,
  selectors: {
    "&:nth-child(2)": { animationDuration: "3.7s", animationDelay: "-1.1s" },
    "&:nth-child(3)": { animationDuration: "4.3s", animationDelay: "-2.3s" },
  },
});

export const prism = style({
  display: "block",
  width: "0.62em",
  height: "0.82em",
  marginLeft: "-0.31em",
  marginTop: "-0.41em",
  clipPath: "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)",
  background: neutral.text,
  willChange: "translate, scale, opacity",
  animation: `${orbitY} 1.55s ${whip} -0.38s infinite, ${prismDepth} 1.55s ${whip} 0s infinite`,
  selectors: {
    [`${prismTrack}:nth-child(2) > &`]: {
      background: mix(neutral.text, 55, neutral.muted),
      animationDuration: "1.85s, 1.85s",
      animationDelay: "-1.56s, -1.1s",
    },
    [`${prismTrack}:nth-child(3) > &`]: {
      background: neutral.muted,
      animationDuration: "2.15s, 2.15s",
      animationDelay: "-2.84s, -2.3s",
    },
  },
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

