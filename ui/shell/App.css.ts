import { style } from "@vanilla-extract/css";
import { vars } from "../shared/tokens/theme.css";

export const root = style({
  height: "100%",
  background: vars.color.bg,
  color: vars.color.text,
  fontFamily: vars.font.family.ui,
  fontSize: vars.font.size.md,
});

export const notice = style({
  margin: 0, padding: vars.space.lg, textAlign: "center", color: vars.color.textMuted,
});

/** Over the workspace while the link is down; it keeps the screen as it was. */
export const banner = style({
  position: "fixed", left: "50%", bottom: `max(${vars.space.lg}, env(safe-area-inset-bottom))`, transform: "translateX(-50%)",
  padding: `${vars.space.sm} ${vars.space.md}`, borderRadius: vars.radius.pill, zIndex: 1000,
  background: vars.color.raised, color: vars.color.text, border: `1px solid ${vars.color.border}`,
  fontSize: vars.font.size.sm,
});

export const retry = style({
  minHeight: vars.control.touchTarget, padding: `0 ${vars.space.md}`, fontFamily: "inherit", fontSize: vars.font.size.md,
  color: vars.color.text, background: vars.color.raised, border: `1px solid ${vars.color.border}`, borderRadius: vars.radius.md,
});
