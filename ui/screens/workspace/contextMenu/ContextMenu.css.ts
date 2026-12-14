import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, space, control, font, radius } = vars;


export const menu = style({
  position: "fixed",
  left: "var(--menu-x, 0px)",
  top: "var(--menu-y, 0px)",
  zIndex: 50,
  minWidth: 180,
  padding: space.xs,
  display: "flex",
  flexDirection: "column",
  background: color.surface,
  color: color.text,
  border: `1px solid ${color.border}`,
  borderRadius: radius.md,
  boxShadow: control.shadow,
  fontSize: font.size.sm,
  userSelect: "none",
});
/** 하위 메뉴 — 부모 항목 오른쪽에 붙고, 화면을 넘으면 왼쪽으로 뒤집는다(data-flip). */
export const submenu = style([menu, {
  position: "absolute",
  top: `calc(-1 * ${space.xs} - 1px)`,
  left: "100%",
  selectors: { "&[data-flip=true]": { left: "auto", right: "100%" } },
}]);
export const row = style({ position: "relative" });
export const item = style({});
export const separator = style({ height: 1, margin: `${space.xs} 0`, background: color.border });
export const keys = style({ marginLeft: "auto", paddingLeft: space.lg, color: color.textMuted });
// Workspace의 전역 button 규칙(.layout button)보다 구체적이어야 한다.
globalStyle(`${menu} button.${item}`, {
  display: "flex",
  alignItems: "center",
  width: "100%",
  padding: `6px ${space.sm}`,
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
