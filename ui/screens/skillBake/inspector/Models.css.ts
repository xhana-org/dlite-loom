export { grow, muted } from "../workspaceParts.css";
import { style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";
import { section } from "./sections.css";

const { color, font, space, stroke } = vars;
export { section, row } from "./sections.css";
export const check = style({
  selectors: { [`${section} &`]: { display: "flex", alignItems: "center", gap: space[2], color: "inherit", whiteSpace: "nowrap" } },
});

// Model rows: label on the left, an always-editable underlined note on the right.
export const model = style({
  display: "grid", gridTemplateColumns: "minmax(0,auto) minmax(0,1fr)", alignItems: "center",
  gap: space[2], fontSize: font.size.xs,
  selectors: { "&[data-checked=false]": { color: color.textMuted } },
});
export const note = style({
  selectors: {
    [`${section} input&`]: {
      background: "transparent", border: "none", borderBottom: `${stroke[1]} solid rgb(from ${color.border} r g b / 0.6)`,
      borderRadius: 0, padding: `${space[0.5]} 0`, color: color.text, width: "100%",
    },
    [`${section} ${model}[data-checked=false] input&`]: { color: color.textMuted },
    [`${section} input&:focus`]: { borderBottomColor: color.accent, outline: "none" },
    [`${section} input&::placeholder`]: { color: color.textMuted, opacity: 0.7 },
  },
});
