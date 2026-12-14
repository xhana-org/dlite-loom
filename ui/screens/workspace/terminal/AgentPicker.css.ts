import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";
import { footer } from "./Terminal.css";

const { color, font, radius, space, stroke, container } = vars;
const border = stroke[1] + " solid " + color.border;
export const picker = style({
  display: "flex",
  flexWrap: "wrap",
  gap: space[2],
  alignItems: "center",
  width: `min(100%, ${container["4xl"]})`,
  margin: "auto",
});
globalStyle(picker + " input", {
  background: color.surface,
  color: color.text,
  border,
  borderRadius: radius.xl,
  padding: `${space[1.5]} ${space[2]}`,
  fontSize: font.size.xs,
});
globalStyle(picker + " input", { flex: "1 1 200px", minWidth: 0 });
globalStyle(footer + " " + picker + " button", {
  padding: `${space[1.5]} ${space[3]}`,
  borderRadius: radius.full,
  fontWeight: font.weight.semibold,
});
globalStyle(footer + " " + picker + " button[data-quiet]", {
  background: "transparent",
  color: color.textMuted,
});
export const pickerNote = style({
  color: color.textMuted,
  overflowWrap: "anywhere",
  flexBasis: "100%",
});
