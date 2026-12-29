import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, size, space, stroke, zIndex } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

/** Single-slot file overlay covering the full chat area down behind the floating composer dock. */
export const overlay = style({
  position: "absolute",
  inset: 0,
  zIndex: zIndex.raised,
  display: "flex",
  flexDirection: "column",
  minWidth: 0,
  minHeight: 0,
  background: color.bg,
});

/** Flat header strip matching Git's diffHead on desktop, centered between drawer & preview controls on compact. */
export const header = style({
  position: "relative",
  flex: "none",
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minWidth: 0,
  minHeight: size[9],
  padding: `0 ${space[2]} 0 ${space[3]}`,
  borderBottom: `${stroke[1]} solid ${color.border}`,
  background: color.surfaceLight,
  "@media": {
    [responsive.compact]: {
      justifyContent: "center",
      minHeight: `calc(${size[12]} + 2 * ${space[2.5]})`,
      paddingInlineStart: `calc(${size[12]} + ${space[3]})`,
      paddingInlineEnd: `calc(3 * ${size[9]} + ${space[4]})`,
    },
  },
});

export const titleWrap = style({
  flex: 1,
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minWidth: 0,
  "@media": {
    [responsive.compact]: {
      flex: "0 1 auto",
      justifyContent: "center",
      maxWidth: "100%",
    },
  },
});

export const fileIcon = style({
  width: icon.sm,
  height: icon.sm,
  flexShrink: 0,
  color: color.textMuted,
});

export const title = style({
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  fontFamily: font.family.mono,
});

export const actions = style({
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  flexShrink: 0,
  "@media": {
    [responsive.compact]: {
      position: "absolute",
      right: space[2],
      top: "50%",
      transform: "translateY(-50%)",
    },
  },
});

export const headerBtn = style({});
globalStyle(`button.${headerBtn}${headerBtn}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[7],
  height: size[7],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
  "@media": {
    [responsive.compact]: {
      width: size[9],
      height: size[9],
    },
  },
});
globalStyle(`button.${headerBtn}${headerBtn}:hover:enabled`, { background: tint(color.text, 10), color: color.text });
globalStyle(`button.${headerBtn}${headerBtn}:disabled`, { opacity: 0.35, cursor: "default" });
globalStyle(`button.${headerBtn}${headerBtn} > svg.lucide`, {
  width: icon.sm,
  height: icon.sm,
  "@media": { [responsive.compact]: { width: icon.lg, height: icon.lg } },
});

export const previewBtn = style({});
globalStyle(`button.${headerBtn}.${previewBtn}`, {
  display: "none",
  "@media": { [responsive.compact]: { display: "grid" } },
});

export const body = style({
  position: "relative",
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
});

export const diffBody = style({
  flex: "1 1 0",
  minHeight: 0,
  overflowX: "clip",
  overflowY: "auto",
  overscrollBehavior: "contain",
  paddingBottom: "var(--dock-height, 0px)",
});

export const blank = style({
  flex: 1,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1.5],
  padding: space[4],
  paddingBottom: "var(--dock-height, 0px)",
  textAlign: "center",
  color: color.textMuted,
  fontSize: font.size.sm,
});

export const noneIcon = style({ width: icon.xl, height: icon.xl, opacity: 0.6 });
