import { motion } from "../../../shared/tokens/motion";
export { bar, grow, muted } from "../workspaceParts.css";
import { style, globalStyle } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, space, font } = vars;
export const brand = style({
  fontSize: font.size.lg,
  letterSpacing: "-0.04em",
});
export const canvas = style({
  flex: 1,
  minHeight: 0,
  overflow: "hidden",
  scrollbarGutter: "stable",
  backgroundImage: `radial-gradient(${color.border} 1px,transparent 1px)`,
  backgroundSize: "20px 20px",
});
export const svg = style({
  display: "block",
  minWidth: "100%",
  minHeight: "100%",
  touchAction: "none",
  userSelect: "none",
});
export const status = style({ padding: `${space.sm} ${space.md}` });
export const wire = style({
  cursor: "pointer",
  fill: "none",
  color: color.textMuted,
  selectors: {
    "&[data-active=true], &:hover": { color: color.accentCalm },
  },
});
export const draft = style({
  pointerEvents: "none",
  stroke: color.accentCalm,
  strokeWidth: 1,
  strokeDasharray: "5 4",
});

// Drop-target ports: grey outlined rings, the snapped one in the accent colour.
export const ports = style({
  pointerEvents: "none",
  fill: color.surface,
  stroke: color.textMuted,
  strokeWidth: 1.5,
});
globalStyle(ports + " circle[data-snap=true]", {
  fill: color.accentCalm,
  stroke: color.accentCalm,
  strokeWidth: 1,
});

export const area = style({
  pointerEvents: "none",
  fill: `rgb(from ${color.accentCalm} r g b / 0.08)`,
  stroke: color.accentCalm,
  strokeWidth: 1,
  strokeDasharray: "4 3",
});
// Hidden and click-through until their arrow is hovered or selected.
export const handles = style({
  color: color.accentCalm,
  cursor: "grab",
  opacity: 0,
  pointerEvents: "none",
  transition: "opacity " + motion.feedback,
  selectors: { "&[data-active=true]": { opacity: 1, pointerEvents: "auto" } },
});
export const handleHit = style({ fill: "transparent", stroke: "none" });
export const handle = style({
  fill: color.surface,
  stroke: "currentColor",
  strokeWidth: 2,
  pointerEvents: "none",
});
