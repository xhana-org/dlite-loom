import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { vars } from "../tokens/theme.css";

const { color, radius, font, space, size, stroke, shadow, container } = vars;
const height = size[12];

export const trigger = style({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minWidth: "5.5em",
  height: size[10],
  padding: `0 ${space[3]}`,
  borderRadius: radius.full,
  border: 0,
  background: tint(color.text, 6),
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  fontVariantNumeric: "tabular-nums",
  cursor: "pointer",
  selectors: {
    "&:enabled:hover": { background: tint(color.text, 9) },
    "&:disabled": { opacity: 0.4, cursor: "default" },
  },
});

export const sheet = style({
  position: "fixed",
  inset: 0,
  margin: "auto",
  width: `min(calc(100vw - ${space[6]}), ${container.sm})`,
  maxWidth: "100%",
  maxHeight: "90dvh",
  boxSizing: "border-box",
  overflowY: "auto",
  background: `rgb(from ${color.surface} r g b / .72)`,
  backdropFilter: "blur(20px) saturate(1.4)",
  WebkitBackdropFilter: "blur(20px) saturate(1.4)",
  color: color.text,
  border: `${stroke[1]} solid ${tint(color.text, 12)}`,
  borderRadius: radius.xl,
  boxShadow: `${shadow.float}, inset 0 1px 0 ${tint(color.text, 10)}`,
  padding: `${space[2]} ${space[3]} ${space[3]}`,
  selectors: { "&::backdrop": { background: "rgb(0 0 0 / .42)" } },
});

export const actions = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
});

globalStyle(`${sheet} ${actions} button[type=button]`, {
  background: "transparent",
  border: 0,
  minHeight: size[12],
  paddingInline: space[3],
  color: color.textMuted,
  fontSize: font.size.sm,
  outline: "none",
});
globalStyle(`${sheet} ${actions} button[type=button]:last-child`, {
  color: color.accent,
  fontWeight: font.weight.semibold,
});

export const track = style({
  position: "relative",
  "::before": {
    content: '""',
    position: "absolute",
    insetInline: 0,
    top: "50%",
    transform: "translateY(-50%)",
    height,
    background: tint(color.text, 7),
    borderRadius: radius.xl,
    pointerEvents: "none",
  },
});

export const columns = style({
  position: "relative",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1],
});

export const sep = style({
  flexShrink: 0,
  color: color.text,
  fontSize: font.size.base,
  fontWeight: font.weight.semibold,
  userSelect: "none",
  pointerEvents: "none",
});

export const wheel = style({
  position: "relative",
  flex: "1 1 0",
  maxWidth: "8em",
  height: `calc(5 * ${height})`,
  boxSizing: "border-box",
  paddingBlock: `calc(2 * ${height})`,
  overflowY: "auto",
  overscrollBehavior: "contain",
  scrollSnapType: "y mandatory",
  scrollbarWidth: "none",
  outline: "none",
  touchAction: "pan-y",
  maskImage: "linear-gradient(transparent, black 37%, black 63%, transparent)",
});

export const row = style({
  height,
  lineHeight: height,
  scrollSnapAlign: "center",
  textAlign: "center",
  cursor: "pointer",
  paddingInline: space[2],
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  fontSize: font.size.base,
  fontVariantNumeric: "tabular-nums",
  color: color.textMuted,
  userSelect: "none",
  selectors: {
    "&[aria-selected=true]": { color: color.text, fontWeight: font.weight.semibold },
  },
});
