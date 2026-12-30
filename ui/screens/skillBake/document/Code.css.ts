import { globalStyle, style } from "@vanilla-extract/css";
import { syntaxKindColors } from "../../../shared/tokens/syntax";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, space } = vars;
export const frame = style({ position: "relative", flex: 1, minHeight: 0 });
export const code = style({});
for (const [kind, tone] of Object.entries(syntaxKindColors)) {
  globalStyle(`${code} [data-syntax="${kind}"]`, { color: tone });
}
export const input = style({});
globalStyle(`${frame} :is(pre,textarea)`, {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  margin: 0,
  padding: space[5],
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  lineHeight: 1.65,
  whiteSpace: "pre",
  tabSize: 4,
  overflow: "auto",
  scrollbarGutter: "stable",
  border: 0,
  fontVariantLigatures: "none",
});
globalStyle(`${frame} textarea`, {
  resize: "none",
  color: "transparent",
  caretColor: color.text,
  background: "transparent",
});
globalStyle(`${frame} pre[aria-hidden=true]`, { pointerEvents: "none" });
