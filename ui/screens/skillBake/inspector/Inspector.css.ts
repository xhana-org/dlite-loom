export { bar, grow, muted } from "../workspaceParts.css";
export { property, propertyName, titleLine, inlineStatus } from "./PropertyField.css";
import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { neutral, vars } from "../../../shared/tokens/theme.css";
import { bar } from "../workspaceParts.css";

const { color, font, icon, motion, radius, space, size, stroke, zIndex } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
export { section, row } from "./sections.css";

export const kindChip = style({
  display: "inline-flex",
  alignItems: "center",
  height: size[5.5],
  paddingInline: space[2],
  borderRadius: radius.xs,
  background: tint(color.accent, 14),
  color: color.accent,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  letterSpacing: "0.02em",
  flex: "0 0 auto",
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

export const collapse = style({
  selectors: {
    [`${bar} button&`]: {
      display: "grid",
      placeItems: "center",
      width: size[8],
      height: size[8],
      padding: 0,
      color: neutral.muted,
      background: "transparent",
      border: "none",
      borderRadius: radius.sm,
      transition: `background ${ease}, color ${ease}`,
    },
    [`${bar} button&:hover`]: { background: color.hover, color: neutral.text },
  },
});
globalStyle(`${bar} button.${collapse} > svg`, { width: icon.md, height: icon.md });

