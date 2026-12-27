import { globalStyle, style } from "@vanilla-extract/css";
import { mix, tint } from "../../../shared/tokens/color";
import { glassSurface } from "../../../shared/tokens/glass";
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

export const bgScrim = style({
  position: "absolute",
  inset: 0,
  background: `linear-gradient(180deg, ${tint(color.bg, 22)} 0%, ${tint(color.bg, 38)} 100%)`,
  pointerEvents: "none",
});

/** Vertically scrollable free-cell grid viewport. */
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

/** Free-cell positioning surface; cell metrics arrive via CSS custom properties. */
export const canvas = style({
  position: "relative",
  width: "100%",
  minHeight: "var(--canvas-h, 100%)",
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
  alignItems: "center",
  justifyContent: "center",
  padding: space[4],
  margin: 0,
  color: color.textMuted,
  fontSize: font.size.sm,
  textAlign: "center",
  pointerEvents: "none",
});

/** Floating + button to open the installed plugins & built-in apps modal. */
export const addBtn = style({});
globalStyle(`button.${addBtn}${addBtn}`, {
  position: "absolute",
  right: space[4],
  bottom: space[4],
  zIndex: zIndex.above,
  display: "grid",
  placeItems: "center",
  width: size[10],
  height: size[10],
  padding: 0,
  borderRadius: radius.full,
  color: color.text,
  cursor: "pointer",
  ...glassSurface({ blur: glass.blur.md }),
});
globalStyle(`button.${addBtn}${addBtn}[aria-label] > svg.lucide`, { width: icon.md, height: icon.md });
