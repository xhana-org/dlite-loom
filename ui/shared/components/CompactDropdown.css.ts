import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { vars } from "../tokens/theme.css";

const { color, radius, font, space, size } = vars;

export const field = style({
  flexShrink: 0,
  selectors: { "&[data-dropdown=field]": { width: "100%" } },
});

export const withIcon = style({
  position: "relative",
  display: "inline-flex",
  alignItems: "center",
  minWidth: 0,
  maxWidth: "100%",
});

export const icon = style({
  position: "absolute",
  insetInlineStart: space[3],
  top: "50%",
  transform: "translateY(-50%)",
  display: "inline-flex",
  alignItems: "center",
  pointerEvents: "none",
  color: color.textMuted,
});

export const inlineIcon = style({
  display: "inline-flex",
  alignItems: "center",
  flex: "none",
  color: color.textMuted,
});

globalStyle(`${withIcon} > select[data-dropdown][data-has-icon]`, {
  paddingInlineStart: `calc(${space[3]} + ${size[4.5]} + ${space[1.5]})`,
});

globalStyle(`${icon} > svg.lucide, ${inlineIcon} > svg.lucide`, {
  width: size[4.5],
  height: size[4.5],
  flex: "none",
});

export const trigger = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  maxWidth: "100%",
  minWidth: 0,
  minHeight: size[8],
  padding: `${space[1]} ${space[3]}`,
  border: 0,
  borderRadius: radius.full,
  background: "transparent",
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  textAlign: "left",
  cursor: "pointer",
  touchAction: "manipulation",
  selectors: {
    "&:enabled:hover": {
      "@media": {
        "(hover: hover)": { background: tint(color.text, 8), color: color.text },
        "(hover: none)": { background: "transparent", color: color.text },
      },
    },
    "&:disabled": { color: color.textMuted, cursor: "default", opacity: 1 },
  },
});

export const label = style({
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const chevron = style({});
globalStyle(`button${trigger} > svg.${chevron}`, {
  width: size[3.5],
  height: size[3.5],
  flex: "none",
  color: color.textMuted,
});
