import { globalStyle, style } from "@vanilla-extract/css";
import { mix, tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, glass, icon, motion, palette, radius, shadow, size, space, stroke, zIndex } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const container = style({
  position: "relative",
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
  background: color.bg,
  userSelect: "none",
});

export const bgImg = style({
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  objectFit: "cover",
  pointerEvents: "none",
});

/** Subtle dark veil over custom backgrounds so icons and bottom bar remain legible. */
export const bgScrim = style({
  position: "absolute",
  inset: 0,
  background: `linear-gradient(180deg, ${tint(color.bg, 22)} 0%, ${tint(color.bg, 38)} 100%)`,
  pointerEvents: "none",
});

/** Vertically scrollable free-cell grid viewport. Horizontal overflow is hidden so drawer gestures stay clean. */
export const grid = style({
  position: "relative",
  zIndex: zIndex.raised,
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  overflowY: "auto",
  overflowX: "hidden",
  scrollbarGutter: "stable",
  padding: `${space[3]} ${space[3]} ${space[14]}`,
});

/** Free-cell positioning surface; dimensions and cell metrics arrive via CSS custom properties. */
export const canvas = style({
  position: "relative",
  width: "100%",
  minHeight: "var(--canvas-h, 100%)",
});

/** Highlight showing the cell a dragged icon will land on. */
export const dropCell = style({
  position: "absolute",
  left: "calc(var(--col, 0) * 100% / var(--cols, 4))",
  top: "calc(var(--row, 0) * var(--row-h, 108px))",
  width: "calc(100% / var(--cols, 4))",
  height: "var(--row-h, 108px)",
  padding: space[1.5],
  boxSizing: "border-box",
  pointerEvents: "none",
});

export const dropCellInner = style({
  width: "100%",
  height: "100%",
  borderRadius: radius["2xl"],
  border: `${stroke[2]} dashed ${tint(color.accent, 75)}`,
  background: tint(color.accent, 14),
});

/** Single app icon cell positioned by its `(col, row)` coordinates. */
export const appCell = style({
  position: "absolute",
  left: "calc(var(--col, 0) * 100% / var(--cols, 4))",
  top: "calc(var(--row, 0) * var(--row-h, 108px))",
  width: "calc(100% / var(--cols, 4))",
  height: "var(--row-h, 108px)",
  boxSizing: "border-box",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "flex-start",
  gap: space[1.5],
  padding: `${space[1.5]} ${space[1]} ${space[0.5]}`,
  cursor: "pointer",
  selectors: {
    "&[data-dragging='yes']": {
      opacity: 0.25,
    },
  },
});

export const appGhost = style({
  position: "fixed",
  zIndex: zIndex.popover,
  pointerEvents: "none",
  opacity: 0.94,
  filter: `drop-shadow(0 ${space[2]} ${space[3]} ${tint(color.bg, 55)})`,
});

/** Mobile-style rounded squircle icon badge. */
export const tile = style({
  position: "relative",
  display: "grid",
  placeItems: "center",
  width: "var(--icon-size, 56px)",
  height: "var(--icon-size, 56px)",
  borderRadius: radius["2xl"],
  border: `${stroke[1]} solid ${tint(color.text, 12)}`,
  background: mix(color.surface, 88, color.bg),
  color: color.text,
  boxShadow: shadow.float,
  backdropFilter: glass.blur.sm,
  WebkitBackdropFilter: glass.blur.sm,
  transition: `transform ${motion.duration.base} ${motion.ease.out}, border-color ${ease}, background ${ease}`,
  willChange: "transform",
  selectors: {
    "&[data-kind='files']": {
      background: mix(palette.gold, 20, color.surface),
      borderColor: tint(palette.gold, 34),
      color: palette.gold,
    },
    "&[data-kind='diff']": {
      background: mix(palette.mint, 20, color.surface),
      borderColor: tint(palette.mint, 34),
      color: palette.mint,
    },
    "&[data-kind='plugin']": {
      background: mix(palette.violet, 22, color.surface),
      borderColor: tint(palette.violet, 36),
      color: palette.violet,
    },
    "&[data-kind='web']": {
      background: mix(palette.sky, 22, color.surface),
      borderColor: tint(palette.sky, 36),
      color: palette.sky,
    },
    "&[data-kind='image']": {
      background: mix(palette.gold, 18, color.surface),
      borderColor: tint(palette.gold, 30),
      color: palette.gold,
    },
    "&[data-kind='file']": {
      background: mix(palette.mint, 16, color.surface),
      borderColor: tint(palette.mint, 28),
      color: palette.mint,
    },
  },
});

globalStyle(`${appCell}:hover ${tile}`, { transform: "scale(1.06)" });
globalStyle(`${appCell}:active ${tile}`, { transform: "scale(0.95)" });
globalStyle(`${tile} > svg.lucide`, { width: "46%", height: "46%", strokeWidth: 1.9 });

/** Live dot on a plugin icon whose background script is currently running. */
export const liveDot = style({
  position: "absolute",
  top: space[1],
  right: space[1],
  width: size[2],
  height: size[2],
  borderRadius: radius.full,
  background: color.success,
  boxShadow: `0 0 0 ${stroke[2]} ${color.surface}`,
});

export const label = style({
  maxWidth: "100%",
  boxSizing: "border-box",
  padding: `0 ${space[1]}`,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  lineHeight: 1.25,
  color: color.text,
  textAlign: "center",
  overflow: "hidden",
  display: "-webkit-box",
  WebkitBoxOrient: "vertical",
  WebkitLineClamp: 2,
  wordBreak: "break-word",
});

globalStyle(`${container}[data-has-bg='yes'] ${label}`, {
  color: color.text,
  textShadow: `0 1px 2px ${tint(color.bg, 95)}, 0 2px 6px ${tint(color.bg, 85)}`,
});

export const emptyHint = style({
  position: "absolute",
  inset: 0,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1.5],
  padding: space[4],
  color: color.textMuted,
  fontSize: font.size.sm,
  textAlign: "center",
  pointerEvents: "none",
});

/** Floating bottom search / quick-add pill bar. */
export const dockWrap = style({
  position: "absolute",
  left: space[3],
  right: space[3],
  bottom: space[3],
  zIndex: zIndex.above,
  display: "flex",
  alignItems: "center",
  gap: space[2],
  maxWidth: vars.container.md,
  marginInline: "auto",
});

export const searchBox = style({
  flex: 1,
  minWidth: 0,
  display: "flex",
  alignItems: "center",
  gap: space[2],
  height: size[9],
  padding: `0 ${space[3]}`,
  borderRadius: radius.full,
  border: `${stroke[1]} solid ${tint(color.text, 14)}`,
  background: tint(color.surface, 88),
  boxShadow: shadow.float,
  backdropFilter: glass.blur.md,
  WebkitBackdropFilter: glass.blur.md,
  transition: `border-color ${ease}, background ${ease}`,
  selectors: {
    "&:focus-within": {
      borderColor: color.accent,
      background: color.surface,
    },
  },
});

export const searchIcon = style({
  width: icon.md,
  height: icon.md,
  flexShrink: 0,
  color: color.textMuted,
});

export const searchInput = style({});
globalStyle(`input.${searchInput}${searchInput}`, {
  flex: 1,
  minWidth: 0,
  height: "100%",
  padding: 0,
  border: "none",
  background: "transparent",
  color: color.text,
  fontFamily: font.family.ui,
  fontSize: font.size.xs,
  outline: "none",
});

export const listBtn = style({});
globalStyle(`button.${listBtn}${listBtn}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[9],
  height: size[9],
  padding: 0,
  borderRadius: radius.full,
  border: `${stroke[1]} solid ${tint(color.text, 14)}`,
  background: tint(color.surface, 88),
  color: color.textMuted,
  boxShadow: shadow.float,
  backdropFilter: glass.blur.md,
  WebkitBackdropFilter: glass.blur.md,
  cursor: "pointer",
  transition: `border-color ${ease}, color ${ease}, background ${ease}`,
});
globalStyle(`button.${listBtn}${listBtn}:hover`, { color: color.text, background: color.surface });
globalStyle(`button.${listBtn}${listBtn}[data-open='yes']`, {
  borderColor: color.accent,
  color: color.accent,
  background: color.surface,
});
globalStyle(`button.${listBtn}${listBtn} > svg.lucide`, { width: icon.md, height: icon.md });

/** Popup catalog above the bottom bar: built-ins, installed plugins, and direct address pinning. */
export const results = style({
  position: "absolute",
  left: 0,
  right: 0,
  bottom: `calc(100% + ${space[2]})`,
  maxHeight: "min(17rem, 48dvh)",
  overflowY: "auto",
  margin: 0,
  padding: space[1.5],
  listStyle: "none",
  borderRadius: radius["2xl"],
  border: `${stroke[1]} solid ${tint(color.text, 14)}`,
  background: tint(color.surface, 92),
  boxShadow: shadow.float,
  backdropFilter: glass.blur.lg,
  WebkitBackdropFilter: glass.blur.lg,
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
});

export const resultRow = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  borderRadius: radius.lg,
  transition: `background ${ease}`,
  selectors: {
    "&:hover": { background: tint(color.text, 7) },
  },
});

export const resultOpen = style({});
globalStyle(`button.${resultOpen}${resultOpen}`, {
  flex: 1,
  minWidth: 0,
  display: "flex",
  alignItems: "center",
  gap: space[2.5],
  padding: `${space[1.5]} ${space[2]}`,
  border: "none",
  borderRadius: radius.lg,
  background: "transparent",
  color: color.text,
  textAlign: "left",
  cursor: "pointer",
});
globalStyle(`button.${resultOpen}${resultOpen} > svg.lucide`, {
  width: icon.md,
  height: icon.md,
  flexShrink: 0,
  color: color.textMuted,
});

export const resultText = style({
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
});
globalStyle(`${resultText} > strong`, {
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});
globalStyle(`${resultText} > small`, {
  fontSize: font.size.xs,
  color: color.textMuted,
  fontFamily: font.family.mono,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const resultPin = style({});
globalStyle(`button.${resultPin}${resultPin}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[7],
  height: size[7],
  marginRight: space[1],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${resultPin}${resultPin}:hover`, { background: tint(color.text, 10), color: color.text });
globalStyle(`button.${resultPin}${resultPin}[data-pinned='yes']`, { color: color.accent });
globalStyle(`button.${resultPin}${resultPin} > svg.lucide`, { width: icon.sm, height: icon.sm });

export const resultStatus = style({
  margin: 0,
  padding: `${space[2.5]} ${space[2]}`,
  textAlign: "center",
  fontSize: font.size.xs,
  color: color.textMuted,
});

/** Lightweight overlay prompt for renaming an app icon or setting a background path. */
export const promptBackdrop = style({
  position: "absolute",
  inset: 0,
  zIndex: zIndex.scrim,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: space[4],
  background: glass.scrim,
  backdropFilter: glass.blur.sm,
  WebkitBackdropFilter: glass.blur.sm,
});

export const promptCard = style({
  width: "min(22rem, 100%)",
  display: "flex",
  flexDirection: "column",
  gap: space[2.5],
  padding: space[4],
  borderRadius: radius["2xl"],
  border: `${stroke[1]} solid ${color.border}`,
  background: color.surface,
  boxShadow: shadow.float,
});
globalStyle(`${promptCard} > strong`, {
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  color: color.text,
});
globalStyle(`${promptCard} > p`, {
  margin: 0,
  fontSize: font.size.xs,
  color: color.textMuted,
  lineHeight: 1.45,
});

export const promptInput = style({});
globalStyle(`input.${promptInput}${promptInput}`, {
  width: "100%",
  boxSizing: "border-box",
  height: size[9],
  padding: `0 ${space[3]}`,
  borderRadius: radius.lg,
  border: `${stroke[1]} solid ${color.border}`,
  background: color.bg,
  color: color.text,
  fontSize: font.size.sm,
  fontFamily: font.family.ui,
  outline: "none",
});
globalStyle(`input.${promptInput}${promptInput}:focus`, { borderColor: color.accent });

export const promptActions = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: space[1.5],
});

export const promptBtn = style({});
globalStyle(`button.${promptBtn}${promptBtn}`, {
  height: size[8],
  padding: `0 ${space[3]}`,
  borderRadius: radius.full,
  border: `${stroke[1]} solid ${color.border}`,
  background: color.raised,
  color: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
});
globalStyle(`button.${promptBtn}${promptBtn}:hover`, { background: color.hover });
globalStyle(`button.${promptBtn}${promptBtn}[data-primary='yes']`, {
  borderColor: color.accent,
  background: color.accent,
  color: color.onAccent,
});
globalStyle(`button.${promptBtn}${promptBtn}[data-leading='yes']`, {
  marginRight: "auto",
});
