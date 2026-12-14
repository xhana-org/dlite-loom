import { motion } from "../../../shared/tokens/motion";
import { style, globalStyle } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font } = vars;
const base = style({
  cursor: "grab",
  fill: "currentColor",
  ":active": { cursor: "grabbing" },
});
export const card = recipe({
  base,
  variants: {
    kind: {
      Entry: { color: color.accentCalm },
      Role: { color: color.accentCalm },
      Agent: { color: color.violet },
      Skill: { color: color.gold },
      SharedSkill: { color: color.accentCalm },
      Shared: { color: color.gold },
      Script: { color: color.gold },
      Model: { color: color.violet },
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
export const kind = style({ fontSize: font.size.sm, fontWeight: 600 });
export const name = style({ fill: color.text, fontWeight: 600 });
export const feature = style({ fill: color.textMuted, fontSize: font.size.sm });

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
  transition: `opacity ${motion.feedback}, stroke ${motion.feedback}, fill ${motion.feedback}`,
});
globalStyle(`${base}[data-connecting=false]:hover ${halo} circle`, {
  opacity: 1,
});
globalStyle(`${halo} circle:is(:hover,[data-active=true])`, {
  opacity: 1,
  fill: color.accentCalm,
  stroke: color.accentCalm,
});

globalStyle(base + "[data-receiving=true] rect", {
  stroke: color.accentCalm,
  fill: color.selected,
});
globalStyle(
  base + "[data-connecting=true] " + halo + " circle[data-active=false]",
  { opacity: 0 },
);
globalStyle(base + " foreignObject input", { width: "100%", height: 26 });
