import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { vars } from "../tokens/theme.css";

const { color, radius, font, icon, space, size, stroke, shadow, container } = vars;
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
  scrollbarWidth: "none",
  background: `rgb(from ${color.surface} r g b / .72)`,
  backdropFilter: "blur(20px) saturate(1.4)",
  WebkitBackdropFilter: "blur(20px) saturate(1.4)",
  color: color.text,
  border: `${stroke[1]} solid ${tint(color.text, 12)}`,
  borderRadius: radius.xl,
  boxShadow: `${shadow.float}, inset 0 1px 0 ${tint(color.text, 10)}`,
  padding: `${space[2]} ${space[3]} ${space[3]}`,
  selectors: {
    "&::backdrop": { background: "rgb(0 0 0 / .42)" },
    "&::-webkit-scrollbar": { display: "none", width: 0, height: 0 },
  },
});

export const actions = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: space[2],
  marginInline: `calc(-1 * ${space[3]})`,
  marginBottom: space[2],
  padding: `${space[0.5]} ${space[3]} ${space[2.5]}`,
  borderBottom: `${stroke[1]} solid ${tint(color.text, 12)}`,
});

export const heading = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[2],
  minWidth: 0,
});

export const headerIcon = style({
  display: "inline-flex",
  alignItems: "center",
  flex: "none",
  color: color.textMuted,
});
globalStyle(`${headerIcon} > svg.lucide`, { width: icon.md, height: icon.md });

export const title = style({
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  color: color.text,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const confirm = style({});
globalStyle(`${sheet} ${actions} button.${confirm}`, {
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  padding: 0,
  border: 0,
  borderRadius: radius.full,
  background: color.accent,
  color: color.ink,
  cursor: "pointer",
  flex: "none",
  outline: "none",
});
globalStyle(`${sheet} ${actions} button.${confirm}:enabled:hover`, {
  background: color.accent,
  color: color.ink,
  filter: "brightness(1.08)",
});
globalStyle(`${sheet} ${actions} button.${confirm}:disabled`, {
  opacity: 0.4,
  cursor: "default",
});
globalStyle(`${sheet} ${actions} button.${confirm} > svg.lucide`, {
  width: icon.md,
  height: icon.md,
  strokeWidth: 2.5,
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
  minWidth: 0,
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
  WebkitMaskImage: "linear-gradient(transparent, black 37%, black 63%, transparent)",
  selectors: {
    [`${columns}[data-dual=yes] &`]: { maxWidth: "8em" },
  },
});

// Higher specificity than MainShell's `${layout} *` scrollbar-width: thin rule so scrollbars never appear.
globalStyle(`dialog${sheet}, ${sheet} ${wheel}`, {
  scrollbarWidth: "none",
});
globalStyle(`dialog${sheet}::-webkit-scrollbar, ${sheet} ${wheel}::-webkit-scrollbar`, {
  display: "none",
  width: 0,
  height: 0,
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
