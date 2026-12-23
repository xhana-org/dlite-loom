import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, space, radius } = vars;
export const frame = style({
  width: "100%", minHeight: 0, flex: 1, border: 0, background: color.bg,
});
export const list = style({
  display: "flex", flexDirection: "column", gap: space[3], flex: 1, minHeight: 0,
  padding: space[4], overflow: "auto", color: color.textMuted, fontSize: font.size.sm,
});
globalStyle(`${list} strong`, { color: color.text });
export const item = style({});
globalStyle(`button.${item}${item}`, {
  background: color.surface, textAlign: "left", padding: space[3], borderRadius: radius.md,
  color: color.text, fontFamily: font.family.mono, cursor: "pointer", overflowWrap: "anywhere",
});
globalStyle(`button.${item}${item}:hover`, { background: color.hover });
export const path = style({ userSelect: "text", overflowWrap: "anywhere", color: color.text });
export const notice = style({ padding: space[3], color: color.textMuted, fontSize: font.size.xs });
