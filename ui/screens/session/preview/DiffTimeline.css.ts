import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, container, font, git, icon, motion, palette, radius, shadow, size, space, stroke, zIndex } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const timeline = style({
  flex: 1,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  color: color.textMuted,
  fontSize: font.size.xs,
  background: color.bg,
});

export const bar = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  minHeight: size[9],
  gap: space[2],
  paddingInline: space[3],
  borderBottom: `${stroke[1]} solid ${color.border}`,
  background: color.surface,
  overflowWrap: "anywhere",
});

export const barTitle = style({
  display: "flex",
  alignItems: "center",
  gap: space[1.5],
  minWidth: 0,
});

export const barRight = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  flexShrink: 0,
});

export const dot = style({
  width: space[1.5],
  height: space[1.5],
  borderRadius: radius.full,
  flexShrink: 0,
  background: color.textMuted,
  opacity: 0.5,
  selectors: {
    "&[data-live=yes]": {
      background: palette.mint,
      opacity: 1,
    },
  },
});

export const name = style({
  color: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  whiteSpace: "nowrap",
});

export const status = style({
  color: color.textMuted,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const count = style({
  fontVariantNumeric: "tabular-nums",
  color: color.textMuted,
});

export const stats = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  fontFamily: font.family.mono,
  fontVariantNumeric: "tabular-nums",
  flexShrink: 0,
});

export const added = style({ color: git.added, fontWeight: font.weight.medium });
export const removed = style({ color: git.removed, fontWeight: font.weight.medium });

export const stage = style({
  position: "relative",
  flex: 1,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
});

export const latest = style({});
globalStyle(`button.${latest}${latest}`, {
  position: "absolute",
  bottom: space[3],
  left: "50%",
  transform: "translateX(-50%)",
  zIndex: zIndex.above,
  color: color.accent,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  cursor: "pointer",
  background: color.raised,
  border: `${stroke[1]} solid ${tint(color.accent, 36)}`,
  borderRadius: radius.full,
  padding: `${space[1.5]} ${space[3.5]}`,
  boxShadow: shadow.float,
  whiteSpace: "nowrap",
  transition: `background ${ease}, border-color ${ease}`,
});
globalStyle(`button.${latest}${latest}:hover`, { background: color.hover, borderColor: color.accent });

export const clear = style({});
globalStyle(`button.${clear}${clear}`, {
  position: "absolute",
  bottom: space[3],
  right: space[3],
  zIndex: zIndex.above,
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  background: color.raised,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.full,
  padding: `${space[1.5]} ${space[3]}`,
  boxShadow: shadow.float,
  whiteSpace: "nowrap",
  transition: `background ${ease}, color ${ease}, border-color ${ease}`,
});
globalStyle(`button.${clear}${clear}:hover`, { background: color.hover, color: color.text, borderColor: tint(color.text, 24) });
globalStyle(`button.${clear}${clear} > svg.lucide`, { width: icon.sm, height: icon.sm, flexShrink: 0 });

export const viewport = style({
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  overscrollBehavior: "contain",
  overflowAnchor: "none",
  scrollbarGutter: "stable",
});

export const content = style({
  selectors: {
    "&[data-empty=yes]": {
      minHeight: "100%",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: space[5],
    },
  },
});

export const empty = style({
  width: "100%",
  maxWidth: container.sm,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center",
  gap: space[2],
});

export const heroIcon = style({
  width: size[10],
  height: size[10],
  marginBottom: space[1],
  borderRadius: radius.xl,
  display: "grid",
  placeItems: "center",
  background: tint(palette.mint, 12),
  border: `${stroke[1]} solid ${tint(palette.mint, 24)}`,
  color: palette.mint,
});
globalStyle(`${heroIcon} > svg.lucide`, { width: icon.lg, height: icon.lg });

export const heroTitle = style({
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
});

export const heroPath = style({
  maxWidth: "100%",
  padding: `${space[0.5]} ${space[2]}`,
  borderRadius: radius.md,
  background: color.surface,
  border: `${stroke[1]} solid ${color.border}`,
  color: color.text,
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  overflowWrap: "anywhere",
});

export const heroDesc = style({
  margin: 0,
  color: color.textMuted,
  fontSize: font.size.xs,
  lineHeight: 1.5,
  wordBreak: "keep-all",
});

export const initialNote = style({
  margin: `${space[2]} 0 0`,
  color: color.textMuted,
  fontSize: font.size.xs,
  opacity: 0.75,
  wordBreak: "keep-all",
});

export const entry = style({
  borderBottom: `${stroke[1]} solid ${color.border}`,
});

/** A change's header; a click folds its lines. */
export const file = style({});
globalStyle(`button.${file}${file}`, {
  position: "sticky",
  top: 0,
  zIndex: zIndex.raised,
  display: "flex",
  alignItems: "center",
  gap: space[2],
  width: "100%",
  minWidth: 0,
  fontFamily: "inherit",
  fontSize: font.size.xs,
  fontWeight: font.weight.normal,
  fontVariantNumeric: "tabular-nums",
  textAlign: "left",
  padding: `${space[2]} ${space[3]}`,
  color: color.textMuted,
  background: color.surface,
  border: "none",
  borderBottom: `${stroke[1]} solid ${color.border}`,
  borderRadius: 0,
  whiteSpace: "nowrap",
  cursor: "pointer",
});
globalStyle(`button.${file}${file}:hover`, { background: color.hover });
export const chevron = style({
  width: icon.sm,
  height: icon.sm,
  flex: "none",
  transition: `transform ${ease}`,
  selectors: { [`${file}[aria-expanded=true] &`]: { transform: "rotate(90deg)" } },
});

export const time = style({
  color: color.textMuted,
  fontFamily: font.family.mono,
});

export const path = style({
  flex: 1,
  minWidth: 0,
  overflowWrap: "anywhere",
  whiteSpace: "normal",
  color: color.text,
  fontFamily: font.family.mono,
});

export const change = style({
  padding: `${space[0.5]} ${space[1.5]}`,
  borderRadius: radius.sm,
  background: tint(color.text, 8),
  color: color.textMuted,
  fontSize: font.size.xs,
});

export const note = style({ margin: 0, padding: space[3], textAlign: "center" });
