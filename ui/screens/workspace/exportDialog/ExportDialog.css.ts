export { grow, muted } from "../workspaceParts.css";
import { style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, space, font, radius } = vars;

export const dialog = style({
  width: "min(640px,85vw)",
  maxHeight: "90vh",
  overflowY: "auto",
  background: color.surface,
  color: color.text,
  padding: space.lg,
  border: `1px solid ${color.border}`,
  borderRadius: radius.md,
  selectors: {
    "&::backdrop": { background: `rgb(from ${color.bg} r g b / 0.76)` },
  },
});
export const header = style({
  display: "flex",
  gap: space.md,
  alignItems: "center",
});
export const list = style({
  maxHeight: "45vh",
  overflow: "auto",
  scrollbarGutter: "stable",
  background: color.bg,
  borderRadius: radius.md,
  marginBottom: space.md,
});
export const row = style({
  padding: space.md,
  borderBottom: `1px solid ${color.border}`,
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
  fontSize: font.size.sm,
  marginTop: space.xs,
  overflowWrap: "anywhere",
});
export const success = style({ color: color.accentCalm });
export const write = style({
  selectors: {
    "button&:enabled": { color: color.accentCalm, borderColor: color.accentCalm },
  },
});
