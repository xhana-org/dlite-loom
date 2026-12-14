import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius } = vars;
export const dialog = style({
  background: color.surface,
  color: color.text,
  border: "1px solid " + color.border,
  borderRadius: radius.md,
  padding: 0,
  width: "min(1000px,94vw)",
  height: "min(760px,86vh)",
  overflow: "hidden",
  selectors: {
    "&[open]": { display: "flex", flexDirection: "column" },
    "&::backdrop": { background: `rgb(from ${color.bg} r g b / 0.76)` },
  },
});
globalStyle(dialog + " :is(header,footer)", {
  display: "flex",
  alignItems: "center",
  padding: 12,
  gap: 12,
  fontSize: 13,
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
  color: color.accentCalm,
});
export const code = style({
  flex: 1,
  overflow: "auto",
  background: color.bg,
  fontFamily: font.family.mono,
  fontSize: 14,
  lineHeight: "23px",
  whiteSpace: "pre",
  tabSize: 4,
  userSelect: "text",
  paddingBlock: 10,
});
globalStyle(code + " div", {
  minWidth: "100%",
  width: "max-content",
  paddingRight: 18,
});
globalStyle(code + " div::before", {
  content: "attr(data-line)",
  display: "inline-block",
  width: "8ch",
  textAlign: "right",
  color: color.textMuted,
  userSelect: "none",
  marginRight: 18,
});
globalStyle(code + " [data-current=yes]", { background: color.selected });
globalStyle(code + " mark", { background: color.accentCalm, color: color.bg });
