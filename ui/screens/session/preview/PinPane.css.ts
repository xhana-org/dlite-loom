import { createVar, fallbackVar, globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, size, space, stroke, zIndex } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const divider = `${stroke[1]} solid ${color.border}`;

/** A pinned view: no title, only what it shows. */
export const pin = style({
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  background: color.bg,
  outline: "none",
  position: "relative",
  selectors: { "&[data-side=sidebar_right]": { borderLeft: divider } },
});

/** The edge's line at rest. */
const line = createVar();

/** Drags the pane's height. A strip of its own: a native page would cover anything laid over it. */
export const edge = style({
  position: "relative",
  flexShrink: 0,
  height: size[1.5],
  touchAction: "none",
  userSelect: "none",
});
globalStyle(`button.${edge}${edge}`, {
  padding: 0,
  border: "none",
  borderRadius: 0,
  background: "transparent",
  cursor: "row-resize",
  outline: "none",
});
globalStyle(`${edge}::before`, {
  content: '""',
  position: "absolute",
  insetInline: 0,
  top: "50%",
  height: stroke[1],
  background: fallbackVar(line, color.border),
  transition: `background ${ease}`,
});
globalStyle(`${edge}:is(:hover, :focus-visible, [data-resizing])::before`, { height: stroke[2], background: neutral.muted });

/** Opened from the handle, above the view: what the preview's toolbar does for a tab. */
export const bar = style({
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  flexShrink: 0,
  padding: `${space[1]} ${space[1.5]} ${space[1]} ${space[2.5]}`,
  background: color.surface,
  borderBottom: `${stroke[1]} solid ${tint(color.text, 8)}`,
  color: color.textMuted,
});
globalStyle(`${bar} > svg.lucide`, { width: icon.sm, height: icon.sm, flexShrink: 0 });

export const title = style({
  flex: 1,
  minWidth: 0,
  marginLeft: space[1],
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: font.size.xs,
  color: color.text,
});

export const tool = style({});
globalStyle(`button.${tool}${tool}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[7],
  height: size[7],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
});
globalStyle(`button.${tool}${tool}:hover:enabled`, { background: tint(color.text, 8), color: color.text });
globalStyle(`button.${tool}${tool}:disabled`, { opacity: 0.35, cursor: "default" });

/** The pin's own color says how far it reaches: this session, this workspace, everywhere. */
globalStyle(`button.${tool}${tool}[data-reach=session]`, { color: color.text });
globalStyle(`button.${tool}${tool}[data-reach=workspace]:enabled`, { color: color.accent });
globalStyle(`button.${tool}${tool}[data-reach=all]:enabled`, { background: color.accent, color: "white" });

// A line-high place lays no ground: only what the view draws shows over what is behind.
globalStyle(`${pin}:is([data-side=composer], [data-side=footer])`, { background: "transparent" });

// Above the composer the pane is a line high: all of it is the view's, and its edge and bar stand on top.
globalStyle(`${pin}[data-side=composer] > button.${edge}`, { position: "absolute", insetInline: 0, bottom: "100%", vars: { [line]: "transparent" } });
globalStyle(`${pin}:is([data-side=composer], [data-side=footer]) > .${bar}`, {
  zIndex: zIndex.popover,
  position: "absolute",
  insetInline: 0,
  bottom: `calc(100% + ${size[1.5]})`,
  background: color.surface,
  border: `${stroke[1]} solid ${tint(color.text, 14)}`,
  borderRadius: radius.lg,
});
