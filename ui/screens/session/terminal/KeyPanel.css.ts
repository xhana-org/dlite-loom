import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, shadow, size, space, stroke, zIndex, container } = vars;

export const panel = style({
  position: "absolute",
  bottom: `calc(100% + ${space[1]})`,
  left: space[2],
  right: space[2],
  zIndex: zIndex.popover,
  display: "grid",
  gridTemplateColumns: "repeat(6, minmax(0, 1fr))",
  gap: space[1.5],
  maxWidth: container.sm,
  padding: space[2],
  background: color.surface,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.xl,
  boxShadow: shadow.float,
  userSelect: "none",
  selectors: {
    "&[data-placement=down]": {
      bottom: "auto",
      top: `calc(100% + ${space[1.5]})`,
      left: 0,
      right: 0,
    },
    "&[data-capsule]": {
      left: 0,
      right: 0,
    },
  },
});

export const key = style({});
globalStyle(`button.${key}${key}`, {
  height: size[10],
  minWidth: 0,
  padding: 0,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.md,
  background: color.raised,
  color: color.text,
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  lineHeight: 1,
  touchAction: "manipulation",
});
globalStyle(`button.${key}${key}:active`, { background: color.selected });
globalStyle(`button.${key}${key}[aria-pressed=true]`, { borderColor: color.accent, color: color.accent });
globalStyle(`button.${key}${key}:disabled`, { opacity: 0.4 });
