import { globalStyle, style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, palette, radius, shadow, space, stroke, icon, motion, zIndex } = vars;

export const menu = style({
  position: "absolute",
  top: `calc(100% + ${space[1]})`,
  right: 0,
  zIndex: zIndex.popover,
  minWidth: "11.5em",
  padding: space[1],
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
  background: color.surface,
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.md,
  boxShadow: shadow.float,
  userSelect: "none",
});

export const badge = style({
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: "1.8em",
  height: "1.8em",
  borderRadius: radius.sm,
  background: tint("currentColor", 14),
});
globalStyle(`${badge} > svg`, { width: icon.sm, height: icon.sm });

export const label = style({
  color: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  whiteSpace: "nowrap",
});

// 종류마다 어느 색인지는 shared/nodeKinds 한 곳에 있다.
export const item = recipe({
  base: {
    selectors: {
      [`${menu} > &`]: {
        display: "flex",
        alignItems: "center",
        gap: space[2],
        width: "100%",
        padding: `${space[1.5]} ${space[2]}`,
        background: "transparent",
        border: "none",
        borderRadius: radius.sm,
        textAlign: "start",
        cursor: "grab",
        touchAction: "none",
        transition: `background-color ${motion.duration.fast} ${motion.ease.standard}`,
      },
      [`${menu} > &:hover:enabled`]: {
        background: tint(color.text, 8),
      },
      [`${menu} > &:active`]: {
        cursor: "grabbing",
      },
    },
  },
  variants: {
    tone: {
      accent: { selectors: { [`${menu} > &`]: { color: color.accent } } },
      gold: { selectors: { [`${menu} > &`]: { color: palette.gold } } },
      violet: { selectors: { [`${menu} > &`]: { color: palette.violet } } },
      mint: { selectors: { [`${menu} > &`]: { color: palette.mint } } },
      sky: { selectors: { [`${menu} > &`]: { color: palette.sky } } },
    },
  },
});
