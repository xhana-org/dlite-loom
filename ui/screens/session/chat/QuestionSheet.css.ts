import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, space, size, stroke } = vars;
/** Text in a step lines up with the text of its choices. */
const inset = space[3];

export const step = style({ display: "grid", gap: space[0.5] });
/** A model the role's model node holds. */
globalStyle(`${step} [data-marked] > span`, { color: color.accent });

export const question = style({
  margin: `${space[1]} 0 ${space[1.5]}`,
  paddingInline: inset,
  fontSize: font.size.base,
  fontWeight: font.weight.semibold,
  lineHeight: 1.4,
  overflowWrap: "anywhere",
  userSelect: "text",
});

/** Why the agent leans the way it does. */
export const why = style({
  margin: `calc(-1 * ${space[1]}) 0 ${space[2]}`,
  paddingInline: inset,
  fontSize: font.size.sm,
  color: color.textMuted,
  lineHeight: 1.45,
  overflowWrap: "anywhere",
  userSelect: "text",
});

/** The line to write one's own answer, quieter than the options until it is picked. */
export const ownLine = style({});
globalStyle(`${ownLine} > span`, { color: color.textMuted });

export const own = style({
  display: "block",
  width: "100%",
  minHeight: size[10],
  maxHeight: "40dvh",
  boxSizing: "border-box",
  padding: `${space[2]} ${inset}`,
  border: 0,
  borderRadius: radius.xl,
  background: tint(color.text, 7),
  color: color.text,
  font: "inherit",
  fontSize: font.size.sm,
  lineHeight: 1.45,
  resize: "none",
  fieldSizing: "content",
  outline: "none",
  selectors: {
    "&:focus-visible": { boxShadow: `inset 0 0 0 ${stroke[1]} ${tint(color.text, 30)}` },
    "&::placeholder": { color: color.textMuted },
  },
} as Parameters<typeof style>[0]);

export const footer = style({ display: "flex", marginTop: space[2] });
globalStyle(`${footer} > button`, {
  padding: `${space[1]} ${inset}`,
  border: 0,
  background: "transparent",
  color: color.textMuted,
  fontSize: font.size.xs,
  cursor: "pointer",
});
globalStyle(`${footer} > button:enabled:hover`, { color: color.text });
globalStyle(`${footer} > button:disabled`, { opacity: 0.4, cursor: "default" });
