import { globalStyle, style } from "@vanilla-extract/css";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, stroke, space, size, motion, zIndex, container } = vars;
const slide = { transition: `transform ${motion.duration.slow} ${motion.ease.out}` };

export const chatPage = style({
  ...slide,
  position: "absolute",
  inset: 0,
  // Horizontal drags stay with the page so the drawer can follow the finger.
  "@media": { [responsive.compact]: { touchAction: "pan-y pinch-zoom" } },
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  selectors: {
    "&[aria-hidden=true]": {
      transform: "translateX(-102%)",
      pointerEvents: "none",
    },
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
  overflowAnchor: "none",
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
  boxShadow: `0 0 0 ${space[1]} color-mix(in srgb, ${color.accent} 12%, transparent)`,
});

export const current = style({
  flex: "1 1 0",
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  color: color.accent,
});

export const outgoing = style({
  position: "relative",
  width: "fit-content",
  maxWidth: "94%",
  marginBlock: space[2.5],
  marginLeft: "auto",
  padding: `${space[3]} ${space[4]} ${space[3]}`,
  borderRadius: `${radius["2xl"]} ${radius.sm} ${radius["2xl"]} ${radius["2xl"]}`,
  background: color.selected,
  border: stroke[1] + " solid color-mix(in srgb, " + color.accent + " 40%, transparent)",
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

export const frozen = style({ display: "contents" });
