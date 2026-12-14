import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, stroke, container, space } = vars;
export const dialog = style({
  background: color.surface,
  color: color.text,
  border: stroke[1] + " solid " + color.border,
  borderRadius: radius.lg,
  padding: 0,
  width: container["5xl"],
  height: "min(768px, 86dvh)",
  overflow: "hidden",
  selectors: {
    "&[open]": { display: "flex", flexDirection: "column" },
    "&::backdrop": { background: `rgb(from ${color.bg} r g b / 0.76)` },
  },
});
globalStyle(dialog + " :is(header,footer)", {
  display: "flex",
  alignItems: "center",
  padding: space[3],
  gap: space[3],
  fontSize: font.size.xs,
});
globalStyle(dialog + " header span", {
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  flex: 1,
  direction: "rtl",
  textAlign: "left",
  color: color.textMuted,
});
globalStyle(dialog + " footer span:last-child", {
  marginLeft: "auto",
  color: color.accent,
});
export const code = style({
  flex: 1,
  overflow: "auto",
  background: color.bg,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  lineHeight: 1.65,
  whiteSpace: "pre",
  tabSize: 4,
  userSelect: "text",
  paddingBlock: space[2.5],
});
globalStyle(code + " div", {
  minWidth: "100%",
  width: "max-content",
  paddingRight: space[5],
});
globalStyle(code + " div::before", {
  content: "attr(data-line)",
  display: "inline-block",
  width: "8ch",
  textAlign: "right",
  color: color.textMuted,
  userSelect: "none",
  marginRight: space[5],
});
globalStyle(code + " [data-current=yes]", { background: color.selected });
globalStyle(code + " mark", { background: color.accent, color: color.bg });
