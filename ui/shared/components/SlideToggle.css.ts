import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../tokens/theme.css";

const { color, radius, motion, space, font } = vars;
export const track = style({
  display: "inline-grid",
  gridAutoFlow: "column",
  gridAutoColumns: "1fr",
  flex: "0 0 auto",
  position: "relative",
  isolation: "isolate",
  background: color.bg,
  borderRadius: radius.full,
  border: `${space[1]} solid ${color.bg}`,
});
export const thumb = style({
  position: "absolute",
  width: "calc(100% / var(--option-count, 1))",
  transform: "translateX(calc(var(--active-index, 0) * 100%))",
  insetBlock: 0,
  left: 0,
  borderRadius: "inherit",
  background: color.accent,
  transition: `transform ${motion.duration.slow} ${motion.ease.out}`,
  pointerEvents: "none",
});
globalStyle(`${track}${track} > button[aria-pressed]`, {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1.5],
  position: "relative",
  color: color.textMuted,
  background: "transparent",
  border: 0,
  padding: `${space[1.5]} ${space[3]}`,
  borderRadius: radius.full,
  fontWeight: font.weight.semibold,
  whiteSpace: "nowrap",
  transition: `color ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`${track}${track} > button[aria-pressed=false]:hover`, {
  color: color.text,
});
globalStyle(`${track}${track} > button[aria-pressed=true]`, { color: color.onAccent });
