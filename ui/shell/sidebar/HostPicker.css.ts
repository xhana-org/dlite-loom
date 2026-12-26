import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { vars } from "../../shared/tokens/theme.css";

const { space, radius, color, font, icon, size, motion } = vars;

export const trigger = style({});
globalStyle(`button.${trigger}${trigger}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  maxWidth: "100%",
  minWidth: 0,
  height: size[8],
  padding: `0 ${space[2]}`,
  border: "none",
  borderRadius: radius.lg,
  background: "transparent",
  color: color.textMuted,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  textAlign: "left",
  cursor: "pointer",
  transition: `background ${motion.duration.fast} ${motion.ease.standard}, color ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`button.${trigger}${trigger}:hover:enabled`, {
  background: tint(color.text, 5),
  color: color.text,
});

export const name = style({
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const chevron = style({
  width: icon.sm,
  height: icon.sm,
  flexShrink: 0,
  opacity: 0.7,
});

export const inlineInput = style({
  width: "100%",
  minWidth: "6rem",
  height: size[8],
  padding: `0 ${space[2]}`,
  borderRadius: radius.lg,
  background: color.bg,
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
});

export const aliasRow = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
});

export const aliasInput = style({
  flex: 1,
  minWidth: 0,
  padding: `${space[1.5]} ${space[2.5]}`,
  borderRadius: radius.md,
  background: color.bg,
  color: color.text,
  fontSize: font.size.sm,
});

export const badge = style({
  flexShrink: 0,
  fontSize: font.size.xs,
  color: color.textMuted,
});

export const hosts = style({
  width: "min(26rem, 90vw)", maxHeight: "75dvh", overflow: "auto",
  margin: "auto", padding: space[4], borderRadius: radius.md,
  background: color.surface, color: color.text, border: "none", fontSize: font.size.sm,
});
globalStyle(`${hosts}::backdrop`, { background: tint(color.text, 25) });
globalStyle(`${hosts} section`, { paddingBlock: space[2], borderBottom: `1px solid ${color.border}` });
globalStyle(`${hosts} section button`, {
  display: "block", width: "100%", textAlign: "left", padding: space[2],
  overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
});
globalStyle(`${hosts} section button:hover`, { background: color.selected });
globalStyle(`${hosts} h3`, { margin: space[2], fontSize: font.size.sm, color: color.textMuted });
