import { globalStyle, style } from "@vanilla-extract/css";
import { vars as v } from "../../../shared/tokens/theme.css";

const c = v.color;

export const menu = style({
  position: "fixed",
  zIndex: 50,
  minWidth: 180,
  padding: v.space.xs,
  display: "flex",
  flexDirection: "column",
  background: c.surface,
  color: c.text,
  border: `1px solid ${c.border}`,
  borderRadius: v.radius.md,
  boxShadow: "0 8px 24px rgb(0 0 0 / 0.35)",
  fontSize: v.font.size.sm,
  userSelect: "none",
});
/** 하위 메뉴 — 부모 항목 오른쪽에 붙고, 화면을 넘으면 왼쪽으로 뒤집는다(data-flip). */
export const submenu = style([menu, {
  position: "absolute",
  top: `calc(-1 * ${v.space.xs} - 1px)`,
  left: "100%",
  selectors: { "&[data-flip=true]": { left: "auto", right: "100%" } },
}]);
export const row = style({ position: "relative" });
export const item = style({});
export const separator = style({ height: 1, margin: `${v.space.xs} 0`, background: c.border });
export const keys = style({ marginLeft: "auto", paddingLeft: v.space.lg, color: c.textMuted });
// Workspace의 전역 button 규칙(.layout button)보다 구체적이어야 한다.
globalStyle(`${menu} button.${item}`, {
  display: "flex",
  alignItems: "center",
  width: "100%",
  padding: `6px ${v.space.sm}`,
  border: "none",
  borderRadius: v.radius.sm,
  background: "transparent",
  color: c.text,
  textAlign: "left",
  cursor: "default",
});
globalStyle(`${menu} button.${item}:is(:hover,:focus-visible,[aria-expanded=true]):enabled`, {
  background: c.selected,
  outline: "none",
});
globalStyle(`${menu} button.${item}:disabled`, { opacity: 0.4 });
