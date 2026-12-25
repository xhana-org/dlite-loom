import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";

const { color, icon, radius, shadow, size, stroke, zIndex } = vars;

/** Hangs on a pinned view's left edge; PinHandle.tsx finds the spot. */
export const handle = style({});
globalStyle(`button.${handle}${handle}`, {
  position: "absolute",
  top: 0,
  left: 0,
  zIndex: zIndex.popover,
  display: "grid",
  placeItems: "center",
  width: size[4.5],
  height: size[7],
  padding: 0,
  border: `${stroke[1]} solid ${tint(color.text, 14)}`,
  borderRadius: radius.md,
  background: color.raised,
  color: color.textMuted,
  boxShadow: shadow.float,
  cursor: "grab",
  touchAction: "none",
  "@media": { [responsive.touch]: { width: size[7], height: size[9] } },
});
globalStyle(`button.${handle}${handle}:is(:hover, [aria-expanded=true])`, { color: color.text });
globalStyle(`button.${handle}${handle}[aria-label] > svg.lucide`, { width: icon.md, height: icon.md });
