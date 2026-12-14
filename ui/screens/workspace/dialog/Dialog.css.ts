import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, shadow, space, stroke, container, size, layout } = vars;

// 모든 다이얼로그의 한 벌 모양 — 사이드바와 같은 말투: 중립 표면, 고른 목차는 옅은 채움, md 모서리.
const tint = (color: string, amount: number) =>
  `color-mix(in srgb, ${color} ${amount}%, transparent)`;

const base = {
  padding: 0,
  display: "flex",
  flexDirection: "column",
  background: color.surface,
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius["3xl"],
  boxShadow: shadow.float,
  overflow: "hidden",
  selectors: {
    "&::backdrop": { background: `rgb(from ${color.bg} r g b / 0.76)` },
  },
} as const;
export const wide = style({
  ...base,
  width: container["3xl"],
  height: "min(512px, 85dvh)",
});
export const narrow = style({
  ...base,
  width: container.lg,
  maxHeight: "85vh",
});

export const header = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  padding: `${space[3]} ${space[5]}`,
  borderBottom: `${stroke[1]} solid ${color.border}`,
});
globalStyle(`${header} > strong`, { flex: 1, fontSize: font.size.base });
export const body = style({ display: "flex", flex: 1, minHeight: 0 });
export const nav = style({
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
  width: layout.dialogNav,
  flex: `0 0 ${layout.dialogNav}`,
  padding: space[2],
  borderRight: `${stroke[1]} solid ${color.border}`,
  background: `color-mix(in srgb, ${color.surface} 45%, ${color.bg})`,
});
globalStyle(`${nav} button`, {
  background: "transparent",
  border: "none",
  textAlign: "left",
  padding: `${space[1.5]} ${space[2]}`,
  borderRadius: radius.full,
  color: color.textMuted,
  fontSize: font.size.xs,
});
globalStyle(`${nav} button:hover`, {
  background: tint(color.text, 6),
  color: color.text,
});
globalStyle(`${nav} button[aria-current=true]`, {
  background: color.active,
  color: color.focus,
});
export const sections = style({
  flex: 1,
  minWidth: 0,
  overflowY: "auto",
  padding: `${space[2]} ${space[5]} ${space[5]}`,
});
export const section = style({
  paddingBlock: space[3],
  borderTop: `${stroke[1]} solid ${color.border}`,
  selectors: { "&:first-child": { borderTop: "none" } },
});
export const sectionHead = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  marginBottom: space[2],
});
globalStyle(`${sectionHead} > h3`, {
  flex: 1,
  margin: 0,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
});
// 넓은 창의 섹션 제목은 목차와 겹치므로 작은 머리글로 낮춘다.
globalStyle(`${wide} ${sectionHead} > h3`, {
  fontSize: font.size.xs,
  letterSpacing: "0.08em",
  color: color.textMuted,
});
export const footer = style({
  display: "flex",
  justifyContent: "flex-end",
  gap: space[2],
  padding: `${space[3]} ${space[5]}`,
  borderTop: `${stroke[1]} solid ${color.border}`,
});
export const primary = style({});
globalStyle(`button.${primary}:enabled`, {
  background: color.accent,
  color: color.ink,
  borderColor: color.accent,
});
globalStyle(`button.${primary}:enabled:hover`, { background: color.focus });

export const row = style({
  display: "flex",
  alignItems: "flex-start",
  gap: space[5],
  paddingBlock: space[2],
});
export const text = style({
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
});
globalStyle(`${text} > span`, { color: color.textMuted, fontSize: font.size.xs });
export const numericInputRow = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  flex: "0 0 auto",
});
globalStyle(`${numericInputRow} input`, {
  width: "7em",
  textAlign: "right",
  fontVariantNumeric: "tabular-nums",
});
export const select = style({
  flex: "0 1 22em",
  minWidth: "10em",
  maxWidth: "60%",
});
export const stack = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-end",
  gap: space[0.5],
});
export const muted = style({
  color: color.textMuted,
  fontSize: font.size.xs,
  margin: 0,
});
export const danger = style({
  color: color.danger,
  fontSize: font.size.xs,
  margin: 0,
});
export const warn = style({
  margin: `${space[2]} 0 0`,
  padding: space[2],
  borderRadius: radius.lg,
  background: tint(color.gold, 12),
  color: color.gold,
  fontSize: font.size.xs,
});

export const level = {
  ok: style({}),
  warn: style({ color: color.gold }),
  full: style({ color: color.danger }),
};
export const meter = style({
  display: "grid",
  gridTemplateColumns: "minmax(7em,auto) 1fr 3.5em",
  gap: space[2],
  alignItems: "center",
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
  paddingBlock: space[0.5],
});
export const track = style({
  height: size[1.5],
  borderRadius: radius.sm,
  background: color.bg,
  overflow: "hidden",
});
export const fill = style({ width: "calc(var(--meter-percent, 0) * 1%)", height: "100%", background: color.accent });
globalStyle(`${fill}.${level.warn}`, { background: color.gold });
globalStyle(`${fill}.${level.full}`, { background: color.danger });
export const meterAside = style({
  gridColumn: "1 / -1",
  color: color.textMuted,
  fontSize: "0.75em",
  marginTop: `calc(-1 * ${space[0.5]})`,
});
export const picture = style({
  display: "block",
  width: "min(220px,60vw)",
  aspectRatio: "1",
  margin: `${space[2]} auto`,
  borderRadius: radius.sm,
});

/** 한 줄 글 칸(주소 등). */
export const textInput = style({ width: "16em", minWidth: 0 });
