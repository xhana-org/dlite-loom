import { motion } from "../../shared/tokens/motion";
import { style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";

const { color, space, font } = vars;
export const layout = style({
  height: "100%",
  display: "flex",
  flexDirection: "column",
});
export const slide = motion.slide;
export const bar = style({
  display: "flex",
  alignItems: "center",
  gap: space.sm,
  padding: space.md,
  flexWrap: "wrap",
  background: color.surface,
  borderBottom: `1px solid ${color.border}`,
});
export const grow = style({
  flex: 1,
  minWidth: 0,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
});
export const muted = style({ color: color.textMuted, fontSize: font.size.sm });
