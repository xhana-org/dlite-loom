import { globalStyle, style } from "@vanilla-extract/css";
import { mix } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, glass, motion, palette, radius, size, space, stroke, zIndex } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

/** Sharp continuous-curvature squircle mask suited to a crisp, linear ADE aesthetic. */
const SQUIRCLE_MASK = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#000" d="M50 0C95 0 100 5 100 50C100 95 95 100 50 100C5 100 0 95 0 50C0 5 5 0 50 0Z"/></svg>`,
)}")`;

/** Subtle glass rim highlight traced along the exact squircle perimeter. */
const SQUIRCLE_RIM = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="r" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fff" stop-opacity="0.24"/><stop offset="38%" stop-color="#fff" stop-opacity="0.06"/><stop offset="70%" stop-color="#fff" stop-opacity="0.02"/><stop offset="100%" stop-color="#fff" stop-opacity="0.12"/></linearGradient></defs><path fill="none" stroke="url(#r)" stroke-width="1.6" d="M50 0.8C94.3 0.8 99.2 5.7 99.2 50C99.2 94.3 94.3 99.2 50 99.2C5.7 99.2 0.8 94.3 0.8 50C0.8 5.7 5.7 0.8 50 0.8Z"/></svg>`,
)}")`;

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
  gap: space[2],
  padding: `${space[1.5]} ${space[1]} ${space[0.5]}`,
  cursor: "pointer",
});

/** Mobile-style rounded squircle icon badge. */
export const tileWrap = style({
  position: "relative",
  width: "var(--icon-size, 56px)",
  height: "var(--icon-size, 56px)",
  filter: "drop-shadow(0 4px 10px rgba(0, 0, 0, 0.17)) drop-shadow(0 1px 3px rgba(0, 0, 0, 0.11))",
  transition: `transform ${motion.duration.base} ${motion.ease.out}, filter ${motion.duration.base} ${motion.ease.out}`,
  willChange: "transform",
});

export const tile = style({
  position: "relative",
  display: "grid",
  placeItems: "center",
  width: "100%",
  height: "100%",
  overflow: "hidden",
  borderRadius: 0,
  maskImage: SQUIRCLE_MASK,
  maskSize: "100% 100%",
  maskRepeat: "no-repeat",
  WebkitMaskImage: SQUIRCLE_MASK,
  WebkitMaskSize: "100% 100%",
  WebkitMaskRepeat: "no-repeat",
  background: mix(color.surface, 88, color.bg),
  color: color.text,
  backdropFilter: glass.blur.sm,
  WebkitBackdropFilter: glass.blur.sm,
  transition: `background ${ease}`,
  selectors: {
    "&::after": {
      content: '""',
      position: "absolute",
      inset: 0,
      zIndex: 2,
      backgroundImage: SQUIRCLE_RIM,
      backgroundSize: "100% 100%",
      backgroundRepeat: "no-repeat",
      opacity: 0.75,
      pointerEvents: "none",
      transition: `opacity ${ease}`,
    },
    "&[data-image='yes']": {
      background: "transparent",
      backdropFilter: "none",
      WebkitBackdropFilter: "none",
    },
    "&[data-kind='files']:not([data-image='yes'])": {
      background: mix(palette.gold, 20, color.surface),
      color: palette.gold,
    },
    "&[data-kind='diff']:not([data-image='yes'])": {
      background: mix(palette.mint, 20, color.surface),
      color: palette.mint,
    },
    "&[data-kind='plugin']:not([data-image='yes'])": {
      background: mix(palette.violet, 22, color.surface),
      color: palette.violet,
    },
    "&[data-kind='web']:not([data-image='yes'])": {
      background: mix(palette.sky, 22, color.surface),
      color: palette.sky,
    },
    "&[data-kind='image']:not([data-image='yes'])": {
      background: mix(palette.gold, 18, color.surface),
      color: palette.gold,
    },
    "&[data-kind='file']:not([data-image='yes'])": {
      background: mix(palette.mint, 16, color.surface),
      color: palette.mint,
    },
  },
});

export const tileImg = style({
  width: "100%",
  height: "100%",
  display: "block",
  objectFit: "cover",
  pointerEvents: "none",
  userSelect: "none",
});

globalStyle(`${appCell}:hover ${tileWrap}`, {
  transform: "scale(1.06)",
  filter: "drop-shadow(0 6px 14px rgba(0, 0, 0, 0.22)) drop-shadow(0 2px 4px rgba(0, 0, 0, 0.13))",
});
globalStyle(`${appCell}:active ${tileWrap}`, { transform: "scale(0.95)" });
globalStyle(`${appCell}:hover ${tile}::after`, { opacity: 1 });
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
  padding: `${space[0.5]} ${space[1.5]}`,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  lineHeight: 1.25,
  color: color.text,
  textShadow: "0 1px 2px rgba(0, 0, 0, 0.72), 0 0 3px rgba(0, 0, 0, 0.45)",
  textAlign: "center",
  overflow: "hidden",
  display: "-webkit-box",
  WebkitBoxOrient: "vertical",
  WebkitLineClamp: 2,
  wordBreak: "break-word",
});

globalStyle(`:root[data-theme="light"] ${container}:not([data-has-bg='yes']) ${label}`, {
  textShadow: "none",
});

globalStyle(`${container}[data-has-bg='yes'] ${label}`, {
  color: color.white,
  textShadow: "0 1px 2px rgba(0, 0, 0, 1), 0 0 3px rgba(0, 0, 0, 0.95), 0 1px 4px rgba(0, 0, 0, 0.9)",
});
