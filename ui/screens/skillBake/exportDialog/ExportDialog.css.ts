export { grow, muted } from "../workspaceParts.css";
import { style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, space, stroke, container } = vars;

export const dialog = style({
  width: container["2xl"],
  maxHeight: "90vh",
  overflowY: "auto",
  background: color.surface,
  color: color.text,
  padding: space[5],
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.lg,
  selectors: {
    "&::backdrop": { background: `rgb(from ${color.bg} r g b / 0.76)` },
  },
});
export const header = style({
  display: "flex",
  gap: space[3],
  alignItems: "center",
});
export const list = style({
  maxHeight: "45vh",
  overflow: "auto",
  scrollbarGutter: "stable",
  background: color.bg,
  borderRadius: radius.lg,
  marginBottom: space[3],
});
export const row = style({
  padding: space[3],
  borderBottom: `${stroke[1]} solid ${color.border}`,
});
export const location = style({
  fontFamily: font.family.mono,
  overflowWrap: "anywhere",
  userSelect: "text",
});
export const label = style({ maxWidth: "35%", overflowWrap: "anywhere" });
export const path = style([location, { flex: 1, minWidth: 0 }]);
export const issue = style({
  color: color.danger,
  fontSize: font.size.xs,
  marginTop: space[1],
  overflowWrap: "anywhere",
});
export const success = style({ color: color.accent });
export const write = style({
  selectors: {
    "button&:enabled": { color: color.accent, borderColor: color.accent },
  },
});
