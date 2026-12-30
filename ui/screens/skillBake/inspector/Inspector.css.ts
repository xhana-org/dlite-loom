export { bar, grow, muted } from "../workspaceParts.css";
export { property, propertyName, titleLine, inlineStatus } from "./PropertyField.css";
import { globalStyle, style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";
import { tint } from "../../../shared/tokens/color";
import { neutral, vars } from "../../../shared/tokens/theme.css";
import { bar } from "../workspaceParts.css";

const { color, font, icon, motion, palette, radius, space, size, stroke, zIndex } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
export { section, row } from "./sections.css";

export const kindChip = recipe({
  base: {
    display: "inline-flex",
    alignItems: "center",
    height: size[5.5],
    paddingInline: space[2],
    borderRadius: radius.xs,
    background: tint("currentColor", 14),
    fontSize: font.size.xs,
    fontWeight: font.weight.semibold,
    letterSpacing: "0.02em",
    flex: "0 0 auto",
  },
  variants: {
    tone: {
      accent: { color: color.accent },
      gold: { color: palette.gold },
      violet: { color: palette.violet },
      mint: { color: palette.mint },
      sky: { color: palette.sky },
    },
  },
  defaultVariants: { tone: "accent" },
});

export const edgeTitle = style({
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  color: color.text,
});

export const danger = style({
  selectors: {
    [`${bar} button&`]: {
      display: "grid",
      placeItems: "center",
      width: size[8],
      height: size[8],
      padding: 0,
      background: "transparent",
      border: "none",
      borderRadius: radius.sm,
      color: tint(color.danger, 68),
      transition: `background ${ease}, color ${ease}`,
    },
    [`${bar} button&:enabled:hover`]: {
      background: tint(color.danger, 14),
      color: color.danger,
    },
    [`${bar} button&:disabled`]: {
      color: neutral.muted,
      opacity: 0.35,
      cursor: "default",
    },
  },
});
globalStyle(`${bar} button.${danger} > svg`, { width: icon.md, height: icon.md });

// Reads as plain text until clicked; the focused field shows an underline.
export const title = style({
  selectors: {
    [`${bar} input&`]: {
      background: "transparent", border: "none", borderBottom: stroke[1] + " solid transparent", borderRadius: 0,
      padding: `${space[0.5]} 0`, fontSize: font.size.sm, fontWeight: font.weight.semibold, color: color.text, cursor: "text",
      fieldSizing: "content", width: "auto", minWidth: "2ch", maxWidth: "36ch", flex: "0 1 auto",
    },
    [`${bar} input&:hover`]: { borderBottomColor: `rgb(from ${color.border} r g b / 0.6)` },
    [`${bar} input&:focus`]: { borderBottomColor: color.accent, outline: "none" },
  },
});
export const nodeHeading = style({ display: "flex", alignItems: "center", gap: space[1], minWidth: 0, maxWidth: "100%" });

export const heading = style({
  position: "sticky",
  top: 0,
  zIndex: zIndex.raised,
  padding: `${space[2]} ${space[3]}`,
  gap: space[2],
  background: color.surface,
  borderBottom: `${stroke[1]} solid ${tint(color.border, 65)}`,
});

export const presetField = style({
  display: "grid",
  gridTemplateColumns: "3rem minmax(0, 1fr)",
  alignItems: "center",
  gap: space[2.5],
  minHeight: size[9],
  paddingBlock: space[1],
  minWidth: 0,
});

export const presetLabel = style({
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  color: color.text,
  whiteSpace: "nowrap",
});

export const presetInput = style({
  selectors: {
    "input&&": {
      width: "100%",
      minWidth: 0,
      minHeight: size[8],
      padding: `${space[1.5]} ${space[2.5]}`,
      borderRadius: radius.sm,
      border: "none",
      background: tint(color.text, 5),
      color: color.text,
      fontSize: font.size.xs,
      fontFamily: "inherit",
      lineHeight: 1.4,
      outline: "none",
      transition: `background ${ease}`,
    },
    "input&&:hover": { background: tint(color.text, 7) },
    "input&&:focus": { background: color.bg },
    "input&&::placeholder": { color: neutral.muted, opacity: 0.7 },
  },
});

