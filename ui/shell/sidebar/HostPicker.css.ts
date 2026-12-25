import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { vars } from "../../shared/tokens/theme.css";

const { space, radius, color, font } = vars;
export const hosts = style({
  width: "min(26rem, 90vw)", maxHeight: "75dvh", overflow: "auto",
  margin: "auto", padding: space[4], borderRadius: radius.md,
  background: color.surface, color: color.text, border: "none", fontSize: font.size.sm,
});
globalStyle(`${hosts}::backdrop`, { background: tint(color.text, 25) });
globalStyle(`${hosts} section`, { paddingBlock: space[2], borderBottom: `1px solid ${color.border}` });
globalStyle(`${hosts} section button`, {
  display: "block", width: "100%", textAlign: "left", padding: space[2],
  overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
});
globalStyle(`${hosts} section button:hover`, { background: color.selected });
globalStyle(`${hosts} h3`, { margin: space[2], fontSize: font.size.sm, color: color.textMuted });
