import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, stroke, space, size, container } = vars;
const border = stroke[1] + " solid " + color.border;

export const permissionDialog = style({
  background: color.surface,
  color: color.text,
  border,
  borderRadius: radius["3xl"],
  padding: space[2.5],
  width: container["2xl"],
  maxWidth: "94dvw",
  maxHeight: "86dvh",
  overflow: "auto",
  selectors: {
    "&[open]": { display: "grid", gap: space[3], gridTemplateColumns: "minmax(0,1fr)" },
    "&::backdrop": { background: `rgb(from ${color.bg} r g b / .76)` },
  },
});

/** What the tool will do, as the agent sent it. */
export const detail = style({
  overflowWrap: "anywhere",
  userSelect: "text",
  minWidth: 0,
  overflow: "auto",
  maxHeight: "54dvh",
  background: color.bg,
  padding: space[3],
  borderRadius: radius.xl,
  fontSize: font.size.sm,
});

export const title = style({ margin: 0, fontWeight: font.weight.medium });
globalStyle(`${title} span`, { marginLeft: space[2], fontSize: font.size.xs, fontWeight: font.weight.normal, color: color.textMuted });

export const choices = style({
  gridColumn: "1 / -1",
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: space[1.5],
  minWidth: 0,
});

globalStyle(permissionDialog + " button", {
  borderRadius: radius.full,
  paddingInline: space[3],
  minHeight: size[8],
});

globalStyle(permissionDialog + " button:last-child", {
  background: color.accent,
  color: color.ink,
  marginInlineStart: "auto",
});
