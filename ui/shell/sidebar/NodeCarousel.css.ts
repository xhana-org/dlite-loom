import { globalStyle, style } from "@vanilla-extract/css";
import { mix, tint } from "../../shared/tokens/color";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, palette, radius, stroke, space, size, motion } = vars;

const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const cardH = `calc(${size[12]} + ${space[2]})`;

export const panel = style({
  display: "flex",
  flexDirection: "column",
  flex: "1 1 0",
  minHeight: 0,
  margin: `${space[2]} ${space[2]} 0`,
  overflow: "hidden",
});

export const header = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: space[1.5],
  flex: "0 0 auto",
  padding: `0 ${space[1]} ${space[1.5]}`,
});

export const heading = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  letterSpacing: "0.03em",
  textTransform: "uppercase",
});
globalStyle(`${heading} > svg.lucide`, {
  width: vars.icon.sm,
  height: vars.icon.sm,
  color: color.accent,
});

export const filters = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[0.5],
  padding: space[0.5],
  borderRadius: radius.full,
  background: tint(color.text, 5),
});

export const filterBtn = style({
  padding: `${space[0.5]} ${space[1.5]}`,
  margin: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  font: "inherit",
  fontSize: "0.85em",
  fontWeight: font.weight.medium,
  cursor: "pointer",
  outline: "none",
  transition: `background ${ease}, color ${ease}`,
  selectors: {
    "&:hover": { color: color.text },
    "&[aria-pressed=true]": {
      background: tint(color.accent, 22),
      color: color.accent,
      fontWeight: font.weight.semibold,
    },
    "&:focus-visible": {
      boxShadow: `inset 0 0 0 ${stroke[1]} ${color.accent}`,
    },
  },
});

export const drumWrap = style({
  position: "relative",
  flex: "1 1 0",
  minHeight: `calc(3 * ${size[12]})`,
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
  containerType: "size",
  selectors: {
    // Center focus cradle
    "&::before": {
      content: '""',
      position: "absolute",
      insetInline: space[0.5],
      top: "50%",
      height: cardH,
      transform: "translateY(-50%)",
      borderRadius: radius.md,
      background: `linear-gradient(155deg, ${tint(color.accent, 10)} 0%, ${tint(color.text, 4)} 60%, ${tint(vars.markdown.strong, 8)} 100%)`,
      border: `${stroke[1]} solid ${tint(color.accent, 34)}`,
      pointerEvents: "none",
      zIndex: 0,
    },
  },
});

export const drum = style({
  position: "relative",
  zIndex: 1,
  flex: "1 1 0",
  minHeight: 0,
  overflowX: "hidden",
  overflowY: "auto",
  overscrollBehavior: "contain",
  scrollSnapType: "y mandatory",
  scrollbarWidth: "none",
  outline: "none",
  paddingInline: space[1],
  paddingBlock: `calc(50cqh - ${cardH} / 2)`,
  maskImage: "linear-gradient(transparent 0%, black 26%, black 74%, transparent 100%)",
  WebkitMaskImage: "linear-gradient(transparent 0%, black 26%, black 74%, transparent 100%)",
});
globalStyle(`${drum}::-webkit-scrollbar`, { display: "none" });

export const card = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  width: "100%",
  height: cardH,
  padding: `0 ${space[2]}`,
  margin: 0,
  border: "none",
  borderRadius: radius.md,
  background: "transparent",
  color: color.textMuted,
  font: "inherit",
  textAlign: "left",
  cursor: "pointer",
  outline: "none",
  scrollSnapAlign: "center",
  transform: "scale(var(--roll-scale, 0.92))",
  opacity: "var(--roll-opacity, 0.55)",
  transition: `color ${ease}`,
  selectors: {
    "&[aria-selected=true]": {
      color: color.text,
    },
    "&[data-open=true]": {
      color: color.text,
    },
    "&[data-afloat]": {
      transform: "none",
      opacity: 1,
      background: color.surface,
      border: `${stroke[1]} solid ${color.border}`,
      boxShadow: vars.shadow.float,
    },
    "&:focus-visible": {
      boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}`,
    },
  },
  "@media": {
    [responsive.reducedMotion]: { transition: "none" },
  },
});

export const iconBox = style({
  display: "grid",
  placeItems: "center",
  width: size[7],
  height: size[7],
  flexShrink: 0,
  borderRadius: radius.md,
  background: tint(color.text, 7),
  color: color.textMuted,
  selectors: {
    "&[data-kind=preset]": {
      background: tint(color.accent, 16),
      color: color.accent,
    },
    "&[data-kind=skill]": {
      background: tint(palette.violet, 16),
      color: palette.violet,
    },
    "&[data-kind=node]": {
      background: tint(palette.sky, 16),
      color: palette.sky,
    },
  },
});
globalStyle(`${iconBox} > svg.lucide`, {
  width: vars.icon.md,
  height: vars.icon.md,
});

export const cardBody = style({
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
});

export const cardTop = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  minWidth: 0,
});

export const cardName = style({
  flex: 1,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
});

export const badge = style({
  flexShrink: 0,
  padding: `0 ${space[1]}`,
  borderRadius: radius.xs,
  fontSize: "0.75em",
  fontFamily: font.family.mono,
  fontWeight: font.weight.semibold,
  letterSpacing: "0.04em",
  lineHeight: 1.5,
  selectors: {
    "&[data-kind=preset]": {
      background: tint(color.accent, 18),
      color: color.accent,
    },
    "&[data-kind=skill]": {
      background: tint(palette.violet, 18),
      color: palette.violet,
    },
    "&[data-kind=node]": {
      background: tint(palette.sky, 18),
      color: palette.sky,
    },
  },
});

export const cardDesc = style({
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: "0.85em",
  color: color.textMuted,
  lineHeight: 1.2,
});

export const preview = style({
  flex: "0 0 auto",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: space[1.5],
  padding: `${space[1.5]} ${space[2]}`,
  marginBottom: `calc(${size[8]} + ${space[4]})`,
  borderTop: `${stroke[1]} solid ${mix(color.border, 70, "transparent")}`,
  color: color.textMuted,
  fontSize: "0.85em",
  fontVariantNumeric: "tabular-nums",
});

export const previewTag = style({
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontFamily: font.family.mono,
  color: color.accent,
});
