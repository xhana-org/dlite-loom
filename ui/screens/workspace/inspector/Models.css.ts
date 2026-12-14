export { grow, muted } from "../workspaceParts.css";
import { style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";
import { section } from "./sections.css";

const { color, space, font } = vars;
export { section, row } from "./sections.css";
export const check = style({
  selectors: { [`${section} &`]: { display: "flex", alignItems: "center", gap: space.sm, color: "inherit", whiteSpace: "nowrap" } },
});

// Model rows: label on the left, an always-editable underlined note on the right.
export const model = style({
  display: "grid", gridTemplateColumns: "minmax(0,auto) minmax(0,1fr)", alignItems: "center",
  gap: space.sm, fontSize: font.size.sm,
  selectors: { "&[data-checked=false]": { color: color.textMuted } },
});
export const note = style({
  selectors: {
    [`${section} input&`]: {
      background: "transparent", border: "none", borderBottom: `1px solid rgb(from ${color.border} r g b / 0.6)`,
      borderRadius: 0, padding: `2px 0`, color: color.text, width: "100%",
    },
    [`${section} ${model}[data-checked=false] input&`]: { color: color.textMuted },
    [`${section} input&:focus`]: { borderBottomColor: color.accent, outline: "none" },
    [`${section} input&::placeholder`]: { color: color.textMuted, opacity: 0.7 },
  },
});
