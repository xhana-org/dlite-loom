import { style } from "@vanilla-extract/css";
import { vars } from "../tokens/theme.css";

const { color, container, font, radius, size, space } = vars;

export const page = style({
  boxSizing: "border-box",
  width: `min(100%, ${container.sm})`,
  height: "100%",
  margin: "0 auto",
  padding: `max(${space[6]}, env(safe-area-inset-top)) ${space[5]} max(${space[6]}, env(safe-area-inset-bottom))`,
  display: "grid",
  alignContent: "safe center",
  justifyItems: "center",
  gap: space[4],
  overflowY: "auto",
  textAlign: "center",
  wordBreak: "keep-all",
});
export const icon = style({ width: "72px", height: "72px", borderRadius: radius["2xl"] });
export const title = style({ margin: 0, fontSize: `calc(${font.size.base} * 1.25)`, fontWeight: font.weight.semibold });
export const how = style({ display: "grid", gap: space[3], width: "100%" });
export const install = style({
  width: "100%",
  minHeight: size[12],
  border: 0,
  borderRadius: radius.full,
  background: color.text,
  color: color.bg,
  font: "inherit",
  fontSize: font.size.base,
  fontWeight: font.weight.semibold,
  cursor: "pointer",
});
export const fold = style({ width: "100%" });
export const more = style({
  display: "grid",
  placeItems: "center",
  minHeight: size[10],
  color: color.textMuted,
  textDecoration: "underline",
  textUnderlineOffset: "0.25em",
  cursor: "pointer",
  selectors: { "&::-webkit-details-marker": { display: "none" }, "[open] > &": { marginBottom: space[2] } },
});
export const steps = style({ margin: 0, padding: 0, display: "grid", gap: space[2], listStyle: "none", counterReset: "step", textAlign: "start" });
export const step = style({
  display: "grid",
  gridTemplateColumns: `${size[7]} 1fr`,
  alignItems: "center",
  gap: space[3],
  padding: space[4],
  borderRadius: radius.xl,
  background: color.surface,
  fontSize: font.size.base,
  lineHeight: 1.45,
  counterIncrement: "step",
  "::before": {
    content: "counter(step)",
    display: "grid",
    placeItems: "center",
    height: size[7],
    borderRadius: radius.full,
    background: color.text,
    color: color.bg,
    fontSize: font.size.sm,
    fontWeight: font.weight.semibold,
  },
});
export const done = style({ margin: 0, fontSize: font.size.base, fontWeight: font.weight.semibold, lineHeight: 1.5 });
export const hint = style({ margin: 0, fontSize: font.size.xs, color: color.textMuted });
