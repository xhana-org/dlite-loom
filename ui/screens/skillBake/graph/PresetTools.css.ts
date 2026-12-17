import { style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font } = vars;
export const status = style({ color: color.textMuted, fontSize: font.size.xs, whiteSpace: "nowrap" });
export const held = style({ color: color.gold });
export const error = style({ color: color.danger, fontSize: font.size.xs });
export const exportTool = style({ selectors: { "&&:enabled": { color: color.mint } } });
