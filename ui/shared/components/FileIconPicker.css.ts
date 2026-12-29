import { style } from "@vanilla-extract/css";
import { mix, tint } from "../tokens/color";
import { dialogScrim } from "../tokens/dialog";
import { responsive } from "../tokens/responsive";
import { vars } from "../tokens/theme.css";

const { color, font, motion, radius, shadow, size, space, stroke, zIndex } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const backdrop = style({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.popover,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: space[4],
  ...dialogScrim,
  backdropFilter: "blur(4px)",
  "@media": {
    [responsive.compact]: {
      alignItems: "flex-end",
      padding: 0,
    },
  },
});

export const panel = style({
  width: "min(40rem, 94vw)",
  height: "min(42rem, 86dvh)",
  display: "flex",
  flexDirection: "column",
  background: color.surface,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.xl,
  boxShadow: shadow.float,
  overflow: "hidden",
  color: color.text,
  "@media": {
    [responsive.compact]: {
      width: "100%",
      height: "88dvh",
      border: "none",
      borderRadius: `${radius["3xl"]} ${radius["3xl"]} 0 0`,
      paddingBottom: "env(safe-area-inset-bottom)",
    },
  },
});

export const header = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: space[2.5],
  minHeight: size[12],
  padding: `${space[2.5]} ${space[4]} ${space[2.5]} ${space[5]}`,
  borderBottom: `${stroke[1]} solid ${color.border}`,
  background: mix(color.surface, 20, color.bg),
});

export const titleGroup = style({
  display: "flex",
  alignItems: "center",
  gap: space[2.5],
  minWidth: 0,
});

export const titleIcon = style({
  width: vars.icon.xl,
  height: vars.icon.xl,
});

export const title = style({
  fontSize: font.size.base,
  fontWeight: font.weight.semibold,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const closeBtn = style({
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  flexShrink: 0,
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
  ":hover": { background: color.hover, color: color.text },
});

export const body = style({
  flex: 1,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[3],
  padding: `${space[3.5]} ${space[4]}`,
  overflow: "hidden",
});

export const searchWrap = style({
  position: "relative",
  display: "flex",
  alignItems: "center",
});

export const searchIcon = style({
  position: "absolute",
  left: space[3],
  width: vars.icon.md,
  height: vars.icon.md,
  color: color.textMuted,
  pointerEvents: "none",
});

export const searchInput = style({
  width: "100%",
  padding: `${space[2]} ${space[3]} ${space[2]} ${space[8]}`,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.md,
  background: color.bg,
  color: color.text,
  fontFamily: font.family.ui,
  fontSize: font.size.sm,
  outline: "none",
  transition: `border-color ${ease}, box-shadow ${ease}`,
  ":focus": {
    borderColor: color.accent,
    boxShadow: `0 0 0 ${stroke[1]} ${tint(color.accent, 30)}`,
  },
});

export const monoInput = style({
  width: "100%",
  padding: `${space[2]} ${space[3]}`,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.md,
  background: color.bg,
  color: color.text,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  outline: "none",
  transition: `border-color ${ease}, box-shadow ${ease}`,
  ":focus": {
    borderColor: color.accent,
    boxShadow: `0 0 0 ${stroke[1]} ${tint(color.accent, 30)}`,
  },
});

export const grid = style({
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(3rem, 1fr))",
  alignContent: "start",
  gap: space[1.5],
  padding: space[2.5],
  borderRadius: radius.lg,
  background: color.bg,
  border: `${stroke[1]} solid ${color.border}`,
});

export const tile = style({
  display: "grid",
  placeItems: "center",
  aspectRatio: "1",
  padding: space[2],
  border: `${stroke[1]} solid transparent`,
  borderRadius: radius.md,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  minWidth: 0,
  transition: `background ${ease}, border-color ${ease}, transform ${ease}`,
  ":hover": {
    background: color.hover,
    color: color.text,
    transform: "scale(1.06)",
  },
  selectors: {
    '&[data-selected="yes"]': {
      background: tint(color.accent, 18),
      borderColor: color.accent,
      color: color.text,
    },
  },
});

export const tileIcon = style({
  width: `calc(${vars.icon.xl} * 1.2)`,
  height: `calc(${vars.icon.xl} * 1.2)`,
});

export const ruleBox = style({
  display: "flex",
  flexDirection: "column",
  gap: space[2],
  padding: space[3],
  borderRadius: radius.lg,
  background: color.surfaceLight,
  border: `${stroke[1]} solid ${color.border}`,
});

export const ruleHeader = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: space[2],
});

export const ruleLabel = style({
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  color: color.textMuted,
});

export const selectedBadge = style({
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  color: color.accent,
  background: tint(color.accent, 14),
  padding: `${space[0.5]} ${space[2]}`,
  borderRadius: radius.full,
});

export const hint = style({
  fontSize: font.size.xs,
  color: color.textMuted,
  lineHeight: 1.45,
});

export const footer = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: space[2],
  padding: `${space[3]} ${space[4]}`,
  borderTop: `${stroke[1]} solid ${color.border}`,
  background: mix(color.surface, 20, color.bg),
});

export const footerActions = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  marginLeft: "auto",
});

export const btn = style({
  padding: `${space[2]} ${space[4]}`,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.md,
  background: color.raised,
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  transition: `background ${ease}, opacity ${ease}`,
  ":hover": { background: color.hover },
  ":disabled": { opacity: 0.45, cursor: "default" },
});

export const primaryBtn = style([btn, {
  background: color.accent,
  borderColor: color.accent,
  color: color.onAccent,
  fontWeight: font.weight.semibold,
  ":hover": { background: color.accent, opacity: 0.9 },
}]);

export const dangerBtn = style([btn, {
  color: color.danger,
  background: "transparent",
  borderColor: tint(color.danger, 45),
  ":hover": { background: tint(color.danger, 14) },
}]);
