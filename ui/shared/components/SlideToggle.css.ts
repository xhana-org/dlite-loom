import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../tokens/theme.css";

const { color, space, control, radius } = vars;
export const track = style({
  display: "inline-grid",
  gridAutoFlow: "column",
  gridAutoColumns: "1fr",
  position: "relative",
  isolation: "isolate",
  background: color.bg,
  borderRadius: radius.pill,
  border: `${space.xs} solid ${color.bg}`,
});
export const thumb = style({
  position: "absolute",
  width: "calc(100% / var(--option-count, 1))",
  transform: "translateX(calc(var(--active-index, 0) * 100%))",
  insetBlock: 0,
  left: 0,
  borderRadius: "inherit",
  background: color.accentCalm,
  transition: `transform ${control.slide} ${control.ease}`,
  pointerEvents: "none",
});
globalStyle(`${track}${track} > button[aria-pressed]`, {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: space.tight,
  position: "relative",
  color: color.textMuted,
  background: "transparent",
  border: 0,
  padding: `${space.tight} ${space.md}`,
  borderRadius: radius.pill,
  fontWeight: 600,
  transition: `color ${control.duration}`,
});
globalStyle(`${track}${track} > button[aria-pressed=false]:hover`, {
  color: color.text,
});
globalStyle(`${track}${track} > button[aria-pressed=true]`, { color: control.ink });
