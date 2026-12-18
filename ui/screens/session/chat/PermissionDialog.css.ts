import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, space, size } = vars;

/** What the tool will do, as the agent sent it. */
export const detail = style({
  overflowWrap: "anywhere",
  userSelect: "text",
  minWidth: 0,
  overflow: "auto",
  maxHeight: "54dvh",
  background: tint(color.bg, 60),
  padding: space[3],
  borderRadius: radius.xl,
  fontSize: font.size.sm,
});

/** The agent's other choices, side by side in equal widths under the detail. */
export const choices = style({
  display: "grid",
  gridAutoFlow: "column",
  gridAutoColumns: "minmax(0,1fr)",
  gap: space[1.5],
  marginTop: space[2.5],
});

globalStyle(`${choices} > button`, {
  height: size[10],
  paddingInline: space[3],
  border: 0,
  borderRadius: radius.full,
  background: tint(color.text, 6),
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  cursor: "pointer",
});
globalStyle(`${choices} > button:hover`, { background: tint(color.text, 9) });
globalStyle(`${choices} > button[data-kind^=reject]`, { color: color.textMuted });
globalStyle(`${choices} > button[data-kind^=reject]:hover`, { color: color.text });
