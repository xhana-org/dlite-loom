import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, radius, space, size, container } = vars;

export const activity = style({
  display: "flex",
  gap: space[3],
  alignItems: "center",
  width: `min(100%, ${container["4xl"]})`,
  margin: "auto",
  fontVariantNumeric: "tabular-nums",
  flexWrap: "wrap",
});

globalStyle(`${activity} [role=status]`, { color: color.text });
globalStyle(`${activity} [role=status]::before`, {
  content: '""',
  display: "inline-block",
  width: size[2],
  height: size[2],
  borderRadius: "50%",
  background: color.textMuted,
  marginRight: space[2],
});

globalStyle(`${activity} button:first-of-type`, {
  marginLeft: "auto",
});

globalStyle(`${activity} button`, {
  padding: `${space[1]} ${space[2.5]}`,
  fontWeight: font.weight.medium,
  color: color.textMuted,
  background: "transparent",
  borderRadius: radius.full,
});
