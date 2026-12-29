import { globalStyle, style } from "@vanilla-extract/css";
import { responsive } from "../tokens/responsive";
import { vars } from "../tokens/theme.css";

const { color, font, motion, radius, shadow, space, stroke, zIndex, layout } = vars;


export const menu = style({
  position: "fixed",
  left: "var(--menu-x, 0px)",
  top: "var(--menu-y, 0px)",
  zIndex: zIndex.popover,
  minWidth: layout.menu,
  padding: space[1],
  display: "flex",
  flexDirection: "column",
  background: color.surface,
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.lg,
  boxShadow: shadow.float,
  fontSize: font.size.xs,
  userSelect: "none",
});
/** 하위 메뉴 — 데스크톱에선 부모 오른쪽(넘으면 왼쪽)에 붙고, 터치·좁은 화면에선 아래로 인라인 확장된다. */
export const submenu = style([menu, {
  position: "absolute",
  top: `calc(-1 * ${space[1]} - ${stroke[1]} + var(--sub-y, 0px))`,
  left: "100%",
  selectors: {
    "&[data-flip=true]": { left: "auto", right: "100%" },
    "&[data-inline=true]": {
      position: "static",
      minWidth: 0,
      marginTop: space[0.5],
      marginLeft: space[3],
      padding: `${space[0.5]} 0 ${space[0.5]} ${space[1.5]}`,
      background: "transparent",
      border: "none",
      borderLeft: `${stroke[1]} solid ${color.border}`,
      borderRadius: 0,
      boxShadow: "none",
    },
  },
}]);
export const row = style({ position: "relative" });
export const item = style({});
export const separator = style({ height: stroke[1], margin: `${space[1]} 0`, background: color.border });
export const keys = style({ marginLeft: "auto", paddingLeft: space[5], color: color.textMuted });
export const arrow = style([keys, {
  display: "inline-flex",
  alignItems: "center",
}]);
globalStyle(`${arrow} > svg.lucide`, {
  display: "block",
  width: vars.icon.sm,
  height: vars.icon.sm,
  transition: `transform ${motion.duration.fast} ${motion.ease.out}`,
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});
globalStyle(`${row}:has(> ${submenu}[data-inline=true]) > ${item} > ${arrow}[data-open] > svg.lucide`, {
  transform: "rotate(90deg)",
});
// Workspace의 전역 button 규칙(.layout button)보다 구체적이어야 한다.
globalStyle(`${menu} button.${item}`, {
  display: "flex",
  alignItems: "center",
  width: "100%",
  padding: `${space[1.5]} ${space[2]}`,
  border: "none",
  borderRadius: radius.sm,
  background: "transparent",
  color: color.text,
  textAlign: "left",
  cursor: "default",
});
globalStyle(`${menu} button.${item}:is(:hover,:focus-visible,[aria-expanded=true]):enabled`, {
  background: color.selected,
  outline: "none",
});
globalStyle(`${menu} button.${item}:disabled`, { opacity: 0.4 });

globalStyle(`${menu} button.${item} > svg.lucide`, {
  width: vars.icon.md,
  height: vars.icon.md,
  marginRight: space[2],
});
globalStyle(`${keys} > svg.lucide`, { display: "block", width: vars.icon.md, height: vars.icon.md });
