import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";
import { bar } from "../workspaceParts.css";

const { color, font, icon, radius, space } = vars;

const button = style({});
globalStyle(`${bar} > button.${button}`, {
  display: "inline-flex", alignItems: "center", gap: space[1], minWidth: 0, maxWidth: "18em",
  padding: `${space[1]} ${space[1.5]}`, background: "transparent", border: "none", borderRadius: radius.sm,
});
globalStyle(`${bar} > button.${button}:hover:enabled`, { background: color.hover });
globalStyle(`${bar} > button.${button} > svg`, { flex: "none", width: icon.sm, height: icon.sm });
globalStyle(`${bar} > button.${button} > span`, { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
export const name = style([button]);
globalStyle(`${bar} > button.${name}`, { color: color.text, fontWeight: font.weight.semibold });
export const use = style([button]);
globalStyle(`${bar} > button.${use}`, { color: color.textMuted, fontSize: font.size.xs });
export const input = style({});
globalStyle(`${bar} > input.${input}`, { minWidth: 0, width: "12em", minHeight: 0, padding: `${space[1]} ${space[1.5]}` });
export const finish = style({});
globalStyle(`${bar} > button.${finish}`, {
  padding: `${space[1]} ${space[2.5]}`, borderRadius: radius.xl, fontSize: font.size.xs,
  background: color.accent, color: color.bg, borderColor: "transparent", whiteSpace: "nowrap",
});
