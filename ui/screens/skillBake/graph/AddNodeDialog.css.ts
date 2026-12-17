import { globalStyle, style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, shadow, space, stroke, container, icon, motion } = vars;

export const panel = style({
  width: container.md,
  padding: 0,
  background: color.surface,
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius["3xl"],
  boxShadow: shadow.float,
  overflow: "hidden",
  selectors: {
    "&::backdrop": { background: `rgb(from ${color.bg} r g b / 0.76)` },
  },
});

export const header = style({
  display: "flex",
  alignItems: "center",
  padding: `${space[3]} ${space[3]} ${space[3]} ${space[5]}`,
  borderBottom: `${stroke[1]} solid ${color.border}`,
});
globalStyle(`${header} > strong`, { flex: 1, fontSize: font.size.base });

export const close = style({});
globalStyle(`${header} > button.${close}`, {
  display: "inline-flex",
  padding: space[1],
  background: "transparent",
  border: "none",
  color: color.textMuted,
});
globalStyle(`${header} > button.${close}:hover:enabled`, { background: "transparent", color: color.text });
globalStyle(`${header} > button.${close} > svg`, { width: icon.md, height: icon.md });

export const grid = style({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(7.5em, 1fr))",
  gap: space[2],
  padding: space[4],
});

export const badge = style({
  display: "grid",
  placeItems: "center",
  width: "2.5em",
  height: "2.5em",
  borderRadius: radius.xl,
  background: tint("currentColor", 14),
});
globalStyle(`${badge} > svg`, { width: icon.lg, height: icon.lg });

export const label = style({ color: color.text, fontSize: font.size.xs, fontWeight: font.weight.medium });

// 종류 색은 그래프 카드(Card.css)와 같은 짝이다.
export const tile = recipe({
  base: {
    selectors: {
      [`${grid} > &`]: {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: space[2],
        padding: `${space[4]} ${space[2]}`,
        background: "transparent",
        border: `${stroke[1]} solid ${color.border}`,
        borderRadius: radius["2xl"],
        cursor: "pointer",
        transition: `background-color ${motion.duration.fast} ${motion.ease.standard}, border-color ${motion.duration.fast} ${motion.ease.standard}`,
      },
      [`${grid} > &:hover:enabled`]: {
        background: tint(color.text, 5),
        borderColor: "currentColor",
      },
    },
  },
  variants: {
    kind: {
      Entry: { selectors: { [`${grid} > &`]: { color: color.accent } } },
      Role: { selectors: { [`${grid} > &`]: { color: color.accent } } },
      Agent: { selectors: { [`${grid} > &`]: { color: color.violet } } },
      Skill: { selectors: { [`${grid} > &`]: { color: color.gold } } },
      SharedSkill: { selectors: { [`${grid} > &`]: { color: color.accent } } },
      Shared: { selectors: { [`${grid} > &`]: { color: color.gold } } },
      Script: { selectors: { [`${grid} > &`]: { color: color.gold } } },
      Model: { selectors: { [`${grid} > &`]: { color: color.violet } } },
      Docs: { selectors: { [`${grid} > &`]: { color: color.mint } } },
    },
  },
});
