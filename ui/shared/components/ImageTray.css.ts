import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { vars } from "../tokens/theme.css";

const { color, icon, radius, size, space, stroke, motion } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

/** A wrapping row of square thumbnails. */
export const tray = style({
  display: "flex",
  flexWrap: "wrap",
  gap: space[2],
  margin: 0,
  padding: 0,
  listStyle: "none",
});

export const thumb = style({
  position: "relative",
  width: `calc(${size[8]} * 2)`,
  height: `calc(${size[8]} * 2)`,
  flex: "none",
  borderRadius: radius.lg,
  overflow: "hidden",
  background: tint(color.text, 6),
  boxShadow: `inset 0 0 0 ${stroke[1]} ${tint(color.text, 12)}`,
});
globalStyle(`${thumb} > img`, { display: "block", width: "100%", height: "100%", objectFit: "cover" });

/** The remove button in a thumbnail's corner. */
export const remove = style({
  position: "absolute",
  top: space[1],
  right: space[1],
  display: "grid",
  placeItems: "center",
  width: size[5.5],
  height: size[5.5],
  padding: 0,
  border: 0,
  borderRadius: radius.full,
  background: tint(color.bg, 80),
  color: color.text,
  cursor: "pointer",
  outline: "none",
  transition: `background ${ease}`,
  selectors: {
    "&:enabled:hover": { background: color.bg },
    "&:disabled": { opacity: 0.4, cursor: "default" },
    "&:focus-visible": { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 40)}` },
  },
});
globalStyle(`${remove} > svg.lucide`, { width: icon.sm, height: icon.sm, strokeWidth: 2.5 });
