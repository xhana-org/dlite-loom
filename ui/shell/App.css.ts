import { style } from "@vanilla-extract/css";
import { vars } from "../shared/tokens/theme.css";

const { stroke, zIndex, color, font, space, radius, size } = vars;

export const root = style({
  height: "100%",
  background: color.bg,
  color: color.text,
  fontFamily: font.family.ui,
  fontSize: font.size.sm,
});

export const notice = style({
  margin: 0, padding: space[5], textAlign: "center", color: color.textMuted,
});

/** Over the workspace while the link is down; it keeps the screen as it was. */
export const banner = style({
  position: "fixed", left: "50%", bottom: `max(${space[5]}, env(safe-area-inset-bottom))`, transform: "translateX(-50%)",
  padding: `${space[2]} ${space[3]}`, borderRadius: radius.full, zIndex: zIndex.banner,
  background: color.raised, color: color.text, border: `${stroke[1]} solid ${color.border}`,
  fontSize: font.size.xs,
});

export const retry = style({
  minHeight: size[12], padding: `0 ${space[3]}`, fontFamily: "inherit", fontSize: font.size.sm,
  color: color.text, background: color.raised, border: `${stroke[1]} solid ${color.border}`, borderRadius: radius.lg,
});
