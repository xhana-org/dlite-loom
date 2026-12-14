import { globalStyle, style } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, space, control, font, radius } = vars;

// 모든 다이얼로그의 한 벌 모양 — 사이드바와 같은 말투: 중립 표면, 고른 목차는 옅은 채움, md 모서리.
const tint = (color: string, amount: number) =>
  `color-mix(in srgb, ${color} ${amount}%, transparent)`;

const base = {
  padding: 0,
  display: "flex",
  flexDirection: "column",
  background: color.surface,
  color: color.text,
  border: `1px solid ${neutral.border}`,
  borderRadius: radius.panel,
  boxShadow: control.shadow,
  overflow: "hidden",
  selectors: {
    "&::backdrop": { background: `rgb(from ${color.bg} r g b / 0.76)` },
  },
} as const;
export const wide = style({
  ...base,
  width: "min(720px,90vw)",
  height: "min(520px,85vh)",
});
export const narrow = style({
  ...base,
  width: "min(520px,85vw)",
  maxHeight: "85vh",
});

export const header = style({
  display: "flex",
  alignItems: "center",
  gap: space.sm,
  padding: `${space.md} ${space.lg}`,
  borderBottom: `1px solid ${neutral.border}`,
});
globalStyle(`${header} > strong`, { flex: 1, fontSize: font.size.lg });
export const body = style({ display: "flex", flex: 1, minHeight: 0 });
export const nav = style({
  display: "flex",
  flexDirection: "column",
  gap: 2,
  width: 168,
  flex: "0 0 168px",
  padding: space.sm,
  borderRight: `1px solid ${neutral.border}`,
  background: `color-mix(in srgb, ${color.surface} 45%, ${color.bg})`,
});
globalStyle(`${nav} button`, {
  background: "transparent",
  border: "none",
  textAlign: "left",
  padding: `6px ${space.sm}`,
  borderRadius: radius.pill,
  color: color.textMuted,
  fontSize: font.size.sm,
});
globalStyle(`${nav} button:hover`, {
  background: tint(color.text, 6),
  color: color.text,
});
globalStyle(`${nav} button[aria-current=true]`, {
  background: control.active,
  color: control.focus,
});
export const sections = style({
  flex: 1,
  minWidth: 0,
  overflowY: "auto",
  padding: `${space.sm} ${space.lg} ${space.lg}`,
});
export const section = style({
  paddingBlock: space.md,
  borderTop: `1px solid ${neutral.border}`,
  selectors: { "&:first-child": { borderTop: "none" } },
});
export const sectionHead = style({
  display: "flex",
  alignItems: "center",
  gap: space.sm,
  marginBottom: space.sm,
});
globalStyle(`${sectionHead} > h3`, {
  flex: 1,
  margin: 0,
  fontSize: font.size.md,
  fontWeight: 600,
});
// 넓은 창의 섹션 제목은 목차와 겹치므로 작은 머리글로 낮춘다.
globalStyle(`${wide} ${sectionHead} > h3`, {
  fontSize: 11,
  letterSpacing: "0.08em",
  color: color.textMuted,
});
export const footer = style({
  display: "flex",
  justifyContent: "flex-end",
  gap: space.sm,
  padding: `${space.md} ${space.lg}`,
  borderTop: `1px solid ${neutral.border}`,
});
export const primary = style({});
globalStyle(`button.${primary}:enabled`, {
  background: color.accentCalm,
  color: control.ink,
  borderColor: color.accentCalm,
});
globalStyle(`button.${primary}:enabled:hover`, { background: control.focus });

export const row = style({
  display: "flex",
  alignItems: "flex-start",
  gap: space.lg,
  paddingBlock: space.sm,
});
export const text = style({
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: 2,
});
globalStyle(`${text} > span`, { color: color.textMuted, fontSize: font.size.sm });
export const numericInputRow = style({
  display: "flex",
  alignItems: "center",
  gap: space.xs,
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
  gap: 2,
});
export const muted = style({
  color: color.textMuted,
  fontSize: font.size.sm,
  margin: 0,
});
export const danger = style({
  color: color.danger,
  fontSize: font.size.sm,
  margin: 0,
});
export const warn = style({
  margin: `${space.sm} 0 0`,
  padding: space.sm,
  borderRadius: radius.md,
  background: tint(color.gold, 12),
  color: color.gold,
  fontSize: font.size.sm,
});

export const level = {
  ok: style({}),
  warn: style({ color: color.gold }),
  full: style({ color: color.danger }),
};
export const meter = style({
  display: "grid",
  gridTemplateColumns: "minmax(7em,auto) 1fr 3.5em",
  gap: space.sm,
  alignItems: "center",
  fontSize: font.size.sm,
  fontVariantNumeric: "tabular-nums",
  paddingBlock: 2,
});
export const track = style({
  height: 6,
  borderRadius: 3,
  background: color.bg,
  overflow: "hidden",
});
export const fill = style({ width: "calc(var(--meter-percent, 0) * 1%)", height: "100%", background: color.accentCalm });
globalStyle(`${fill}.${level.warn}`, { background: color.gold });
globalStyle(`${fill}.${level.full}`, { background: color.danger });
export const meterAside = style({
  gridColumn: "1 / -1",
  color: color.textMuted,
  fontSize: "0.75em",
  marginTop: -2,
});
export const picture = style({
  display: "block",
  width: "min(220px,60vw)",
  aspectRatio: "1",
  margin: `${space.sm} auto`,
  borderRadius: radius.sm,
});

/** 한 줄 글 칸(주소 등). */
export const textInput = style({ width: "16em", minWidth: 0 });
