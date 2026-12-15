export { bar, grow } from "../workspaceParts.css";
export { paper } from "./paper.css";
import { responsive } from "../../../shared/tokens/responsive";
import { style, globalStyle } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, space, motion, stroke, zIndex } = vars;

export const toggle = style({
  position: "relative",
  isolation: "isolate",
  display: "grid",
  gridTemplateColumns: "repeat(2,1fr)",
  padding: space[1],
  borderRadius: radius.lg,
  background: color.bg,
  border: stroke[1] + " solid " + color.border,
  "::before": {
    content: '""',
    position: "absolute",
    zIndex: zIndex.under,
    insetBlock: space[1],
    left: space[1],
    width: "calc(50% - " + space[1] + ")",
    borderRadius: radius.sm,
    background: color.raised,
    boxShadow: "inset 0 0 0 " + stroke[1] + " " + color.border,
    transition: `transform ${motion.duration.base} ${motion.ease.out}`,
  },
  selectors: { "&[data-preview=true]::before": { transform: "translateX(100%)" } },
});
globalStyle(toggle + " button[aria-pressed]", {
  background: "transparent",
  border: 0,
  color: neutral.muted,
  padding: space[2] + " " + space[3],
  fontWeight: font.weight.semibold,
  transition: `color ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(toggle + "[data-preview] button[aria-pressed=true]", { color: neutral.text, background: "transparent" });
globalStyle(toggle + " button[aria-pressed]:hover", { color: neutral.text });
globalStyle(toggle + "::before", { "@media": { [responsive.reducedMotion]: { transition: "none" } } });

export const stack = style({
  display: "grid",
  gap: space[3],
  whiteSpace: "normal",
});

export const card = style({
  display: "grid",
  gap: space[2],
  padding: space[3],
  border: stroke[1] + " solid " + color.border,
  borderRadius: radius.lg,
  background: color.surface,
  color: neutral.text,
});

export const cardHead = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
});

export const badge = style({
  color: neutral.muted,
  fontSize: font.size.xs,
  whiteSpace: "nowrap",
});

export const field = style({
  width: "100%",
  minWidth: 0,
  color: neutral.text,
  background: color.raised,
  border: stroke[1] + " solid " + color.border,
  borderRadius: radius.sm,
  padding: `${space[1.5]} ${space[2]}`,
  fontFamily: "inherit",
  fontSize: "inherit",
});

export const titleInput = style([field, {
  fontSize: "1.25em",
  fontWeight: font.weight.bold,
}]);

export const headingInput = style([field, {
  flex: 1,
  fontWeight: font.weight.semibold,
}]);

export const textarea = style([field, {
  lineHeight: 1.55,
  resize: "vertical",
  fieldSizing: "content",
  minHeight: "3.5em",
  whiteSpace: "pre-wrap",
}]);

export const actions = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  marginLeft: "auto",
});

export const blockItem = style({
  display: "block",
  padding: space[2],
  color: neutral.text,
  background: color.raised,
  borderRadius: radius.sm,
  whiteSpace: "pre-wrap",
  fontSize: font.size.xs,
  ":hover": { background: color.border },
});

export const language = style({
  display: "block",
  color: neutral.muted,
  fontSize: font.size.xs,
  marginBottom: space[0.5],
});

export const emptyHint = style({
  color: neutral.muted,
  fontSize: font.size.xs,
});

export const importBox = style([card, {
  marginBottom: space[3],
  borderColor: color.accent,
}]);

export const errorText = style({
  color: color.danger,
  fontSize: font.size.xs,
});
