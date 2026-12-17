import { style, globalStyle } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, motion, size } = vars;
const base = style({
  cursor: "grab",
  fill: "currentColor",
  ":active": { cursor: "grabbing" },
});
export const card = recipe({
  base,
  variants: {
    kind: {
      Entry: { color: color.accent },
      Role: { color: color.accent },
      Agent: { color: color.violet },
      Skill: { color: color.gold },
      SharedSkill: { color: color.accent },
      Shared: { color: color.gold },
      Script: { color: color.gold },
      Model: { color: color.violet },
      Docs: { color: color.mint },
    },
  },
});
globalStyle(`${base} rect`, {
  fill: color.surface,
  stroke: color.border,
  strokeWidth: 0.85,
});
globalStyle(`${base}:is(:hover,[data-active=true]) rect`, {
  stroke: "currentColor",
  fill: color.selected,
});
export const kind = style({ fontSize: font.size.xs, fontWeight: font.weight.semibold });
export const name = style({ fill: color.text, fontWeight: font.weight.semibold });
export const feature = style({ fill: color.textMuted, fontSize: font.size.xs });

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

globalStyle(base + "[data-receiving=true] rect", {
  stroke: color.accent,
  fill: color.selected,
});
globalStyle(
  base + "[data-connecting=true] " + halo + " circle[data-active=false]",
  { opacity: 0 },
);
globalStyle(base + " foreignObject input", { width: "100%", height: size[6.5] });
