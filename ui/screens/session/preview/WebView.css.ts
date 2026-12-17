import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, icon, radius, size, space } = vars;

/** The page's place: the desktop's webview covers exactly this box. */
export const box = style({
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: "flex",
  background: color.bg,
});

/** A remote device: the page goes to its own browser. */
export const away = style({
  flex: 1,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1.5],
  padding: space[6],
  textAlign: "center",
  color: color.textMuted,
  fontSize: font.size.sm,
});
globalStyle(`${away} > strong`, { color: color.text, fontSize: font.size.base, fontWeight: font.weight.semibold });
globalStyle(`${away} > small`, {
  maxWidth: "100%",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
});
globalStyle(`${away} > p`, { margin: `${space[2]} 0`, maxWidth: "28rem" });

export const awayIcon = style({ width: size[10], height: size[10], strokeWidth: 1.5 });

export const openAway = style({});
globalStyle(`button.${openAway}${openAway}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  height: size[10],
  padding: `0 ${space[4]}`,
  border: "none",
  borderRadius: radius.full,
  background: color.accent,
  color: color.bg,
  fontWeight: font.weight.semibold,
  cursor: "pointer",
});
globalStyle(`button.${openAway}${openAway}:hover`, { background: tint(color.accent, 85) });
globalStyle(`button.${openAway}${openAway} > svg.lucide`, { width: icon.md, height: icon.md });
