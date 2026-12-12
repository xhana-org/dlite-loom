import { style, globalStyle } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";
import { vars as v } from "../../../shared/tokens/theme.css";
const c = v.color;
export const brand = style({
  fontSize: v.font.size.lg,
  letterSpacing: "-0.04em",
});
export const canvas = style({
  flex: 1,
  minHeight: 0,
  overflow: "hidden",
  scrollbarGutter: "stable",
  backgroundImage: `radial-gradient(${c.border} 1px,transparent 1px)`,
  backgroundSize: "20px 20px",
});
export const svg = style({
  display: "block",
  minWidth: "100%",
  minHeight: "100%",
  touchAction: "none",
  userSelect: "none",
});
export const status = style({ padding: `${v.space.sm} ${v.space.md}` });
export const wire = style({
  cursor: "pointer",
  fill: "none",
  color: c.textMuted,
  selectors: {
    "&[data-active=true], &:hover": { color: c.accent },
  },
});
const base = style({
  cursor: "grab",
  fill: "currentColor",
  ":active": { cursor: "grabbing" },
});
export const card = recipe({
  base,
  variants: {
    kind: {
      Entry: { color: c.mint },
      Role: { color: c.accent },
      Agent: { color: c.violet },
      Skill: { color: c.gold },
      SharedSkill: { color: c.mint },
      Shared: { color: c.gold },
      Script: { color: c.gold },
      Model: { color: c.violet },
    },
  },
});
globalStyle(`${base} rect`, {
  fill: c.surface,
  stroke: c.border,
  strokeWidth: 0.85,
});
globalStyle(`${base}:is(:hover,[data-active=true]) rect`, {
  stroke: "currentColor",
  fill: c.selected,
});
export const kind = style({ fontSize: v.font.size.sm, fontWeight: 600 });
export const name = style({ fill: c.text, fontWeight: 600 });
export const feature = style({ fill: c.textMuted, fontSize: v.font.size.sm });

export const draft = style({pointerEvents:"none",stroke:c.mint,strokeWidth:1,strokeDasharray:"5 4"});

// Drop-target ports: grey outlined rings, the snapped one in the accent colour.
export const ports = style({pointerEvents:"none",fill:c.surface,stroke:c.textMuted,strokeWidth:1.5});
globalStyle(ports+" circle[data-snap=true]",{fill:c.mint,stroke:c.mint,strokeWidth:1});

export const area = style({pointerEvents:"none",fill:`rgb(from ${c.accent} r g b / 0.08)`,stroke:c.accent,strokeWidth:1,strokeDasharray:"4 3"});
export const ghost = style({ pointerEvents: "none", opacity: 0.7 });
// Hidden and click-through until their arrow is hovered or selected.
export const handles = style({
  color: c.accent, cursor: "grab", opacity: 0, pointerEvents: "none", transition: "opacity 120ms",
  selectors: { "&[data-active=true]": { opacity: 1, pointerEvents: "auto" } },
});
export const handleHit = style({ fill: "transparent", stroke: "none" });
export const handle = style({ fill: c.surface, stroke: "currentColor", strokeWidth: 2, pointerEvents: "none" });
// Invisible ring around a card; its ports appear only while the pointer is inside it.
// Grey outlined rings while the card is hovered; the hovered or dragged-from port turns accent.
export const halo = style({ cursor: "crosshair" });
globalStyle(`${halo} path`, { fill: "transparent", stroke: "none" });
globalStyle(`${halo} circle`, {
  fill: c.surface, stroke: c.textMuted, strokeWidth: 0.85,
  opacity: 0, transition: "opacity 120ms, stroke 120ms, fill 120ms",
});
globalStyle(`${base}[data-connecting=false]:hover ${halo} circle`, { opacity: 1 });
globalStyle(`${halo} circle:is(:hover,[data-active=true])`, {
  opacity: 1, fill: c.mint, stroke: c.mint,
});

globalStyle(base+"[data-receiving=true] rect",{stroke:c.mint,fill:c.selected});
globalStyle(base+"[data-connecting=true] "+halo+" circle[data-active=false]",{opacity:0});
globalStyle(base+" foreignObject input",{width:"100%",height:26});
