import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { glassSurface } from "../../shared/tokens/glass";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, icon, radius, shadow, size, space, stroke, zIndex } = vars;

/** Unified file viewer frame (Source + Diff + loading/error). */
export const frame = style({
  position: "relative",
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
});

export const diffBody = style({
  flex: "1 1 0",
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  overflowX: "clip",
  overflowY: "auto",
  overscrollBehavior: "contain",
  paddingBottom: "var(--dock-height, 0px)",
});

export const blank = style({
  flex: 1,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1.5],
  padding: space[4],
  paddingBottom: "var(--dock-height, 0px)",
  textAlign: "center",
  color: color.textMuted,
  fontSize: font.size.sm,
});

export const noneIcon = style({ width: icon.xl, height: icon.xl, opacity: 0.6 });

/** Floating bottom-right controls (Diff <-> Source toggle, Markdown render toggle, image home background). */
export const floatingTools = style({
  position: "absolute",
  right: space[4],
  bottom: `calc(var(--dock-height, 0px) + ${space[4]})`,
  zIndex: zIndex.raised,
  display: "flex",
  alignItems: "center",
  gap: space[2],
});

export const reading = style({});
globalStyle(`button.${reading}${reading}`, {
  display: "grid",
  placeItems: "center",
  width: size[10],
  height: size[10],
  padding: 0,
  borderRadius: radius.full,
  color: color.text,
  cursor: "pointer",
  ...glassSurface({ blur: vars.glass.blur.md }),
});
globalStyle(`button.${reading}${reading}[aria-label] > svg.lucide`, { width: icon.md, height: icon.md });
globalStyle(`button.${reading}${reading}[data-active="yes"]`, { color: color.accent });

export const imageStage = style({
  flex: 1,
  minHeight: 0,
  overflow: "auto",
  display: "grid",
  placeItems: "center",
  padding: space[4],
  background: color.bg,
});

export const image = style({
  maxWidth: "100%",
  maxHeight: "100%",
  objectFit: "contain",
  borderRadius: radius.md,
  boxShadow: shadow.float,
});

export const sheetWrap = style({
  flex: 1,
  minHeight: 0,
  overflow: "auto",
  background: color.bg,
  padding: space[3],
  WebkitOverflowScrolling: "touch",
});

export const sheetTable = style({
  borderCollapse: "collapse",
  width: "max-content",
  minWidth: "100%",
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
});
globalStyle(`${sheetTable} td`, {
  padding: `${space[1.5]} ${space[2.5]}`,
  border: `${stroke[1]} solid ${color.border}`,
  color: color.text,
  whiteSpace: "nowrap",
  maxWidth: "36ch",
  overflow: "hidden",
  textOverflow: "ellipsis",
});
globalStyle(`${sheetTable} tr:first-child td`, {
  background: color.surface,
  fontWeight: font.weight.semibold,
  position: "sticky",
  top: 0,
});
globalStyle(`${sheetTable} tr:nth-child(even) td`, {
  background: tint(color.surface, 45),
});

export const pdfFrame = style({
  flex: 1,
  minHeight: 0,
  width: "100%",
  border: "none",
  background: color.bg,
});
