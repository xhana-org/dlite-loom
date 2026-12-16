import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { mix, tint } from "../../shared/tokens/color";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, shadow, size, space, stroke, container } = vars;
const sunken = mix(color.surface, 45, color.bg);
const soft = tint(color.text, 6);
const divide = `${stroke[1]} solid ${tint(color.text, 8)}`;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const compact = responsive.compact;
const rise = keyframes({ from: { transform: "translateY(100%)" } });
const sheetMotion = `${motion.duration.base} ${motion.ease.out}`;

export const dialog = style({
  background: sunken,
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius["3xl"],
  boxShadow: shadow.float,
  padding: 0,
  width: container["5xl"],
  height: "min(780px, 86dvh)",
  overflow: "hidden",
  selectors: {
    "&[open]": { display: "flex", flexDirection: "column" },
    "&::backdrop": { background: `rgb(from ${color.bg} r g b / 0.76)` },
  },
  "@media": {
    [compact]: {
      inset: "auto 0 0",
      width: "100%",
      maxWidth: "none",
      height: "88dvh",
      maxHeight: "92dvh",
      margin: 0,
      border: "none",
      borderRadius: `${radius["3xl"]} ${radius["3xl"]} 0 0`,
      paddingBottom: "env(safe-area-inset-bottom)",
      animation: `${rise} ${sheetMotion}`,
    },
    [`${compact} and ${responsive.reducedMotion}`]: { animation: "none" },
  },
});

export const header = style({
  display: "flex",
  alignItems: "center",
  gap: space[2.5],
  minHeight: size[12],
  padding: `${space[2.5]} ${space[3]} ${space[2.5]} ${space[4]}`,
  borderBottom: divide,
  flexShrink: 0,
  "@media": {
    [compact]: {
      padding: `${space[2]} ${space[2.5]} ${space[2]} ${space[3.5]}`,
      gap: space[2],
    },
  },
});

export const badge = style({
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  flexShrink: 0,
  borderRadius: radius.lg,
  background: soft,
  color: color.accent,
});
globalStyle(`${badge} > svg`, { width: icon.md, height: icon.md });

export const heading = style({
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
});

export const title = style({
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  color: color.text,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const path = style({
  fontSize: font.size.xs,
  color: color.textMuted,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  direction: "rtl",
  textAlign: "left",
});

export const actions = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  flexShrink: 0,
});

export const actionButton = style({});
globalStyle(`${dialog} button.${actionButton}`, {
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
  "@media": { [compact]: { width: size[10], height: size[10] } },
});
globalStyle(`${dialog} button.${actionButton}:hover:enabled`, {
  background: soft,
  color: color.text,
});
globalStyle(`${dialog} button.${actionButton}[aria-pressed=true]`, {
  background: tint(color.accent, 14),
  color: color.accent,
});
globalStyle(`${dialog} button.${actionButton}[aria-pressed=true]:hover:enabled`, {
  background: tint(color.accent, 22),
});
globalStyle(`${dialog} button.${actionButton} > svg`, {
  width: icon.md,
  height: icon.md,
});

export const imageStage = style({
  flex: 1,
  minHeight: 0,
  overflow: "auto",
  display: "grid",
  placeItems: "center",
  padding: space[4],
  background: color.bg,
});

export const image = style({
  maxWidth: "100%",
  maxHeight: "100%",
  objectFit: "contain",
  borderRadius: radius.md,
  boxShadow: shadow.float,
});

export const sheetWrap = style({
  flex: 1,
  minHeight: 0,
  overflow: "auto",
  background: color.bg,
  padding: space[3],
  WebkitOverflowScrolling: "touch",
});

export const sheetTable = style({
  borderCollapse: "collapse",
  width: "max-content",
  minWidth: "100%",
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
});
globalStyle(`${sheetTable} td`, {
  padding: `${space[1.5]} ${space[2.5]}`,
  border: `${stroke[1]} solid ${color.border}`,
  color: color.text,
  whiteSpace: "nowrap",
  maxWidth: "36ch",
  overflow: "hidden",
  textOverflow: "ellipsis",
});
globalStyle(`${sheetTable} tr:first-child td`, {
  background: color.surface,
  fontWeight: font.weight.semibold,
  position: "sticky",
  top: 0,
});
globalStyle(`${sheetTable} tr:nth-child(even) td`, {
  background: tint(color.surface, 45),
});

export const pdfFrame = style({
  flex: 1,
  minHeight: 0,
  width: "100%",
  border: "none",
  background: color.bg,
});

export const footer = style({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: space[2],
  padding: `${space[2.5]} ${space[4]}`,
  borderTop: divide,
  fontSize: font.size.xs,
  color: color.textMuted,
  fontVariantNumeric: "tabular-nums",
  flexShrink: 0,
  "@media": {
    [compact]: {
      padding: `${space[2]} ${space[3]}`,
    },
  },
});

export const navButton = style({});
globalStyle(`${dialog} button.${navButton}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  padding: `${space[1]} ${space[2.5]}`,
  border: "none",
  borderRadius: radius.full,
  background: soft,
  color: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  transition: `background ${ease}, opacity ${ease}`,
});
globalStyle(`${dialog} button.${navButton}:hover:enabled`, {
  background: color.selected,
});
globalStyle(`${dialog} button.${navButton}:disabled`, {
  opacity: 0.35,
  cursor: "default",
});
globalStyle(`${dialog} button.${navButton} > svg`, {
  width: icon.sm,
  height: icon.sm,
});

export const position = style({
  marginLeft: "auto",
  color: color.accent,
  fontWeight: font.weight.medium,
});
