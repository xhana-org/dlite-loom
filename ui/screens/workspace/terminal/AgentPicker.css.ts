import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";
import { footer } from "./Terminal.css";

const { color, space, control, font, radius } = vars;
const border = "1px solid " + color.border;
export const picker = style({
  display: "flex",
  flexWrap: "wrap",
  gap: 8,
  alignItems: "center",
  width: "min(100%,880px)",
  margin: "auto",
});
globalStyle(picker + " input", {
  background: color.surface,
  color: color.text,
  border,
  borderRadius: control.radius,
  padding: `${space.tight} ${space.sm}`,
  fontSize: font.size.sm,
});
globalStyle(picker + " input", { flex: "1 1 200px", minWidth: 0 });
globalStyle(footer + " " + picker + " button", {
  padding: `${space.tight} ${space.md}`,
  borderRadius: radius.pill,
  fontWeight: 600,
});
globalStyle(footer + " " + picker + " button[data-quiet]", {
  background: "transparent",
  color: color.textMuted,
});
export const pickerNote = style({
  color: color.textMuted,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  minWidth: 0,
  flex: "1 1 160px",
});
