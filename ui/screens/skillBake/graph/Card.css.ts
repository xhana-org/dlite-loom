import { style, globalStyle } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";
import { mix, tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, motion, palette, size } = vars;
const base = style({
  cursor: "grab",
  fill: "currentColor",
  ":active": { cursor: "grabbing" },
});
export const card = recipe({
  base,
  variants: {
    // The tone each kind takes is in shared/nodeKinds.
    tone: {
      accent: { color: color.accent },
      gold: { color: palette.gold },
      violet: { color: palette.violet },
      mint: { color: palette.mint },
      sky: { color: palette.sky },
    },
  },
});
// The card's own frame only: an icon, accent bar, or chip draws its own shapes.
export const frame = style({
  fill: color.surface,
  stroke: color.border,
  strokeWidth: 1,
  transition: `fill ${motion.duration.fast} ${motion.ease.standard}, stroke ${motion.duration.fast} ${motion.ease.standard}, stroke-width ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`${base}:hover > ${frame}`, {
  stroke: "currentColor",
  fill: mix("currentColor", 8, color.surface),
});
globalStyle(`${base}[data-linked=true] > ${frame}`, {
  stroke: "currentColor",
  strokeWidth: 1.75,
  fill: mix("currentColor", 14, color.surface),
});
globalStyle(`${base}[data-active=true] > ${frame}`, {
  stroke: "currentColor",
  strokeWidth: 1.75,
  fill: tint("currentColor", 16),
});
// A system node.
globalStyle(`${base}[data-system] > ${frame}`, { strokeDasharray: "4 3" });
export const accentBar = style({
  fill: "currentColor",
  stroke: "none",
  pointerEvents: "none",
});
export const kind = style({
  fontSize: "0.75em",
  fontWeight: font.weight.semibold,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
});
export const icon = style({ fill: "none", stroke: "currentColor", pointerEvents: "none" });
export const chip = style({ pointerEvents: "none" });
globalStyle(`${chip} rect`, {
  fill: "currentColor",
  fillOpacity: 0.16,
  stroke: "currentColor",
  strokeOpacity: 0.55,
  strokeWidth: 1,
});
globalStyle(`${chip} text`, {
  fill: color.text,
  fontSize: "0.78em",
  fontWeight: font.weight.semibold,
  fontVariantNumeric: "tabular-nums",
});
export const name = style({
  fill: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
});
export const feature = style({
  fill: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
});

export const ghost = style({ pointerEvents: "none", opacity: 0.7 });
// Invisible ring around a card; its ports appear only while the pointer is inside it.
// Grey outlined rings while the card is hovered; the hovered or dragged-from port turns accent.
export const halo = style({ cursor: "crosshair" });
globalStyle(`${halo} path`, { fill: "transparent", stroke: "none" });
globalStyle(`${halo} circle`, {
  fill: color.surface,
  stroke: color.textMuted,
  strokeWidth: 0.85,
  opacity: 0,
  transition: `opacity ${motion.duration.fast} ${motion.ease.standard}, stroke ${motion.duration.fast} ${motion.ease.standard}, fill ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`${base}[data-connecting=false]:hover ${halo} circle`, {
  opacity: 1,
});
globalStyle(`${halo} circle:is(:hover,[data-active=true])`, {
  opacity: 1,
  fill: color.accent,
  stroke: color.accent,
});

globalStyle(`${base}[data-receiving=true] > ${frame}`, {
  stroke: color.accent,
  strokeWidth: 1.5,
  fill: tint(color.accent, 16),
});
globalStyle(
  base + "[data-connecting=true] " + halo + " circle[data-active=false]",
  { opacity: 0 },
);
globalStyle(base + " foreignObject input", { width: "100%", height: size[6.5] });
