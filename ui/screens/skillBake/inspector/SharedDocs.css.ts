export { muted } from "../workspaceParts.css";
export { section, row } from "./sections.css";
export { danger } from "./Inspector.css";
import { style } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, space } = vars;

export const list = style({ display: "grid", gap: space[0.5], margin: 0, padding: 0, listStyle: "none" });
export const item = style({ display: "flex", alignItems: "center", gap: space[1.5], minWidth: 0 });
export const name = style({
  selectors: {
    [`${item} > button&`]: {
      flex: "1 1 auto", minHeight: 0, padding: `${space[0.5]} ${space[1.5]}`, background: "transparent",
      border: "none", borderRadius: radius.md, textAlign: "start", color: neutral.text, fontSize: font.size.xs,
    },
    [`${item} > button&[aria-current=true]`]: { background: color.raised, fontWeight: font.weight.semibold },
  },
});
