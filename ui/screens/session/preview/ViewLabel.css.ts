import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, icon, radius, size } = vars;

/** Runs or stops a plugin's scripts, where the view's icon would be. */
export const pluginButton = style({});
globalStyle(`button.${pluginButton}${pluginButton}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[5.5],
  height: size[5.5],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: "inherit",
  cursor: "pointer",
});
globalStyle(`button.${pluginButton}${pluginButton}:hover`, { background: tint(color.text, 12) });
globalStyle(`button.${pluginButton}${pluginButton}[aria-label] > svg.lucide`, { width: icon.sm, height: icon.sm, fill: "currentColor" });
globalStyle(`button.${pluginButton}${pluginButton}[data-running]`, { color: color.accent });
