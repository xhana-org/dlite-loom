export { bar, grow, muted } from "../workspaceParts.css";
export { property, propertyName } from "./PropertyField.css";
import { style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { neutral, vars } from "../../../shared/tokens/theme.css";
import { bar } from "../workspaceParts.css";

const { color, font, radius, space, size, stroke, zIndex } = vars;
export { section, row } from "./sections.css";
export const danger = style({
  selectors: {
    "button&": { background: "transparent", border: "none", borderRadius: radius.lg },
    "button&:enabled": { color: color.danger },
    "button&:enabled:hover": { background: tint(color.danger, 14) },
  },
});

// Reads as plain text until clicked; the focused field shows an underline.
export const title = style({
  selectors: {
    [`${bar} input&`]: {
      background: "transparent", border: "none", borderBottom: stroke[1] + " solid transparent", borderRadius: 0,
      padding: `${space[0.5]} 0`, fontWeight: font.weight.semibold, cursor: "text",
      fieldSizing: "content", width: "auto", minWidth: "2ch", maxWidth: "36ch", flex: "0 1 auto",
    },
    [`${bar} input&:hover`]: { borderBottomColor: `rgb(from ${color.border} r g b / 0.6)` },
    [`${bar} input&:focus`]: { borderBottomColor: color.accent, outline: "none" },
  },
});
export const nodeHeading = style({ display: "flex", alignItems: "center", gap: space[1], minWidth: 0, maxWidth: "100%" });
export const toggleSlot = style({ display: "flex", alignItems: "center", justifyContent: "flex-start" });

export const heading = style({ position: "sticky", top: 0, zIndex: zIndex.raised, padding: `${space[2]} ${space[3.5]}` });
export const collapse = style({
  selectors: {
    [`${bar} button&`]: {
      width: size[8], height: size[8], padding: 0, fontSize: font.size.base, lineHeight: 1,
      color: neutral.muted, background: "transparent", border: "none", borderRadius: radius.lg,
    },
    [`${bar} button&:hover`]: { background: color.hover, color: neutral.text },
  },
});

