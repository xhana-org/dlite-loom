import { globalStyle, style } from "@vanilla-extract/css";
import { neutral, vars as v } from "../../shared/tokens/theme.css";

const c = v.color, p = v.space;

export const page = style({
  minHeight: "100%", display: "flex", justifyContent: "center", alignItems: "flex-start",
  padding: `max(${p.lg}, env(safe-area-inset-top)) ${p.lg} max(${p.lg}, env(safe-area-inset-bottom))`,
  overflowY: "auto",
});
export const card = style({
  width: "min(420px, 100%)", marginTop: "8vh", display: "flex", flexDirection: "column", gap: p.md,
  padding: p.lg, background: c.surface, border: `1px solid ${neutral.border}`, borderRadius: v.radius.panel,
});
globalStyle(`${card} h1`, { margin: 0, fontSize: v.font.size.lg });
globalStyle(`${card} h2`, { margin: 0, fontSize: v.font.size.md, fontWeight: 600 });
globalStyle(`${card} p, ${card} ol`, { margin: 0, color: c.textMuted, fontSize: v.font.size.sm, lineHeight: 1.5 });
globalStyle(`${card} ol`, { paddingLeft: "1.2em" });
globalStyle(`${card} button, ${card} input`, {
  minHeight: v.control.touchTarget, fontSize: v.font.size.lg, fontFamily: "inherit", color: c.text, background: c.bg,
  border: `1px solid ${neutral.border}`, borderRadius: v.radius.md, padding: `0 ${p.md}`,
});
globalStyle(`${card} button:disabled`, { opacity: 0.5 });
globalStyle(`${card} input:focus-visible, ${card} button:focus-visible`, { outline: `2px solid ${v.control.focus}`, outlineOffset: 1 });
export const form = style({ display: "flex", flexDirection: "column", gap: p.sm });
globalStyle(`${form} label`, { display: "flex", flexDirection: "column", gap: p.xs, fontSize: v.font.size.sm });
export const code = style({ letterSpacing: "0.4em", textAlign: "center", fontVariantNumeric: "tabular-nums", fontSize: `calc(${v.font.size.lg} * 1.5)` });
export const primary = style({});
globalStyle(`${card} button.${primary}`, { background: c.mint, color: v.control.ink, borderColor: c.mint, fontWeight: 600 });
export const danger = style({ color: c.danger });
export const section = style({ display: "flex", flexDirection: "column", gap: p.sm, paddingTop: p.md, borderTop: `1px solid ${neutral.border}` });
