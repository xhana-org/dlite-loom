import { style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, shadow, space, stroke, zIndex } = vars;

export const panel = style({
  position: "fixed",
  zIndex: zIndex.popover,
  width: "min(36rem, calc(100vw - 16px))",
  maxHeight: "min(24rem, 60vh)",
  display: "flex",
  flexDirection: "column",
  borderRadius: radius.md,
  border: `${stroke[1]} solid ${color.border}`,
  background: color.surface,
  boxShadow: shadow.float,
  overflow: "hidden",
  fontFamily: font.family.ui,
  fontSize: font.size.sm,
});
export const head = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  padding: `${space[1.5]} ${space[2]}`,
  borderBottom: `${stroke[1]} solid ${color.border}`,
  color: color.textMuted,
});
export const name = style({ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: color.text, fontFamily: font.family.mono });
export const tab = style({
  padding: `${space[0.5]} ${space[2]}`,
  border: 0,
  borderRadius: radius.sm,
  background: "transparent",
  color: color.textMuted,
  font: "inherit",
  cursor: "pointer",
  selectors: { "&[aria-pressed=true]": { background: tint(color.accent, 16), color: color.text } },
});
export const list = style({ overflowY: "auto", padding: space[1] });
export const item = style({
  display: "block",
  width: "100%",
  padding: `${space[1]} ${space[2]}`,
  border: 0,
  borderRadius: radius.sm,
  background: "transparent",
  color: color.text,
  textAlign: "left",
  font: "inherit",
  cursor: "pointer",
  selectors: { "&:hover, &:focus-visible": { background: tint(color.accent, 10), outline: "none" } },
});
export const where = style({ display: "flex", gap: space[2], color: color.textMuted, fontSize: font.size.xs });
export const lines = style({ margin: `${space[0.5]} 0 0`, fontFamily: font.family.mono, fontSize: font.size.xs, lineHeight: 1.5, whiteSpace: "pre", overflow: "hidden", textOverflow: "ellipsis" });
export const mark = style({ background: tint(color.accent, 14) });
export const note = style({ padding: space[3], color: color.textMuted });
