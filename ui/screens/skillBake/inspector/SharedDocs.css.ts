export { muted } from "../workspaceParts.css";
export { section, row } from "./sections.css";
export { danger } from "./Inspector.css";
import { style, globalStyle } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, space } = vars;

/** The shared skill's documents against the hosts it stacks on: a name column, one check column a host. */
export const table = style({ width: "100%", borderCollapse: "collapse", fontSize: font.size.xs });
globalStyle(`${table} :is(th, td)`, { padding: `${space[0.5]} ${space[1]}`, fontWeight: "inherit" });
globalStyle(`${table} th`, { color: neutral.muted, textAlign: "center" });
globalStyle(`${table} th:first-child`, { textAlign: "start" });
globalStyle(`${table} td:not(:first-child)`, { textAlign: "center", width: "1%" });
export const host = style({ display: "inline-block", maxWidth: "8ch", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
export const name = style({
  selectors: {
    "button&": {
      maxWidth: "100%", minHeight: 0, padding: `${space[0.5]} ${space[1.5]}`, background: "transparent",
      border: "none", borderRadius: radius.md, textAlign: "start", color: neutral.text,
    },
    "button&[aria-current=true]": { background: color.raised, fontWeight: font.weight.semibold },
  },
});
