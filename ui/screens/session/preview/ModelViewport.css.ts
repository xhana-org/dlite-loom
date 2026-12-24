import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { backdropBlur } from "../../../shared/tokens/glass";
import { vars } from "../../../shared/tokens/theme.css";
import { MODEL_BACKDROP_BOTTOM, MODEL_BACKDROP_TOP } from "./viewportPalette";

const { color, font, icon, motion, radius, size, space, stroke } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const stage = style({
  position: "relative",
  flex: 1,
  minHeight: 0,
  width: "100%",
  overflow: "hidden",
  background: `linear-gradient(180deg, ${MODEL_BACKDROP_TOP} 0%, ${MODEL_BACKDROP_BOTTOM} 100%)`,
  touchAction: "none",
  userSelect: "none",
});

export const canvas = style({
  display: "block",
  width: "100%",
  height: "100%",
  cursor: "grab",
  selectors: {
    "&:active": { cursor: "grabbing" },
  },
});

export const toolbar = style({
  position: "absolute",
  left: "50%",
  bottom: space[3],
  transform: "translateX(-50%)",
  display: "flex",
  alignItems: "center",
  gap: space[1],
  padding: space[1],
  borderRadius: radius.full,
  background: `rgb(from ${color.bg} r g b / 0.72)`,
  border: `${stroke[1]} solid ${tint(color.text, 14)}`,
  ...backdropBlur(vars.glass.blur.sm),
});

export const toolButton = style({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1],
  height: size[8],
  paddingInline: space[2.5],
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
  selectors: {
    "&:hover": { background: tint(color.text, 10), color: color.text },
    "&[aria-pressed=true]": { background: tint(color.accent, 20), color: color.accent },
  },
});
globalStyle(`${toolButton} > svg`, { width: icon.sm, height: icon.sm });

export const fallback = style({
  position: "absolute",
  inset: 0,
  display: "grid",
  placeItems: "center",
  padding: space[4],
  color: color.textMuted,
  fontSize: font.size.sm,
  textAlign: "center",
});
