import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, shadow, size, space, stroke, zIndex } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const menu = style({
  position: "absolute",
  zIndex: zIndex.popover,
  width: "min(22rem, calc(100% - 1rem))",
  display: "flex",
  flexDirection: "column",
  gap: space[1.5],
  padding: space[1.5],
  borderRadius: radius["2xl"],
  border: `${stroke[1]} solid ${tint(color.text, 10)}`,
  background: color.raised,
  boxShadow: shadow.float,
});

export const toggle = style({});
globalStyle(`button.${toggle}${toggle}`, {
  display: "flex",
  alignItems: "center",
  gap: space[2],
  height: size[8],
  padding: `0 ${space[3]}`,
  border: "none",
  borderRadius: radius.full,
  background: tint(color.text, 6),
  color: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  transition: `background ${ease}`,
});
globalStyle(`button.${toggle}${toggle}:hover:enabled`, { background: tint(color.text, 10) });
globalStyle(`button.${toggle}${toggle}:disabled`, { opacity: 0.4, cursor: "default" });
globalStyle(`button.${toggle}${toggle} > svg.lucide`, { width: icon.md, height: icon.md, color: color.accent });

/** Web | local, one list shown at a time. */
export const kinds = style({
  display: "flex",
  padding: stroke[2],
  borderRadius: radius.full,
  background: tint(color.text, 6),
});

export const kind = style({});
globalStyle(`button.${kind}${kind}`, {
  flex: 1,
  height: size[7],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${kind}${kind}[aria-selected=true]`, { background: color.bg, color: color.text });

export const list = style({
  margin: 0,
  padding: 0,
  listStyle: "none",
  maxHeight: "18rem",
  overflowY: "auto",
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
});

export const empty = style({
  padding: `${space[4]} ${space[2]}`,
  textAlign: "center",
  color: color.textMuted,
  fontSize: font.size.xs,
});

export const row = style({
  display: "flex",
  alignItems: "center",
  borderRadius: radius.lg,
  transition: `background ${ease}`,
  selectors: { "&:hover": { background: tint(color.text, 6) } },
});

export const open = style({});
globalStyle(`button.${open}${open}`, {
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: space[0.5],
  padding: `${space[1.5]} ${space[2.5]}`,
  border: "none",
  borderRadius: radius.lg,
  background: "transparent",
  color: color.text,
  textAlign: "left",
  cursor: "pointer",
});
globalStyle(`button.${open}${open} > *`, { maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
globalStyle(`button.${open}${open} > strong`, { fontSize: font.size.xs, fontWeight: font.weight.medium });
globalStyle(`button.${open}${open} > small`, { fontSize: font.size.xs, color: color.textMuted, fontFamily: font.family.mono });

export const remove = style({});
globalStyle(`button.${remove}${remove}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[7],
  height: size[7],
  marginRight: space[1],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
});
globalStyle(`button.${remove}${remove}:hover`, { background: tint(color.text, 10), color: color.text });
globalStyle(`button.${remove}${remove}[aria-label] > svg.lucide`, { width: icon.sm, height: icon.sm });
