import { style } from "@vanilla-extract/css";
import { vars } from "../tokens/theme.css";

const { color, font, radius, size, space, stroke } = vars;

export const form = style({ display: "grid", gap: space[3], width: "100%" });

const pill = { minHeight: size[10], border: 0, borderRadius: radius.full, font: "inherit", cursor: "pointer" } as const;
export const scan = style({ ...pill, background: color.text, color: color.bg, selectors: { "&[hidden]": { display: "none" } } });
export const go = style({ ...pill, background: "transparent", color: color.text });

export const input = style({
  boxSizing: "border-box",
  width: "100%",
  minHeight: size[10],
  padding: `0 ${space[3]}`,
  borderRadius: radius.xl,
  border: `${stroke[1]} solid ${color.border}`,
  background: color.surface,
  color: color.text,
  // Smaller text makes iOS zoom the page in.
  fontSize: font.size.base,
});
export const wrong = style({
  margin: 0,
  fontSize: font.size.xs,
  color: color.danger,
  textAlign: "center",
  wordBreak: "keep-all",
  selectors: { "&:empty": { display: "none" } },
});
