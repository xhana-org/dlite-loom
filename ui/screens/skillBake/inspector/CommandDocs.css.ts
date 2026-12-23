import { style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

export { section, row } from "./sections.css";
export { danger } from "./Inspector.css";

export const inline = style({
  display: "inline-flex", alignItems: "center", gap: vars.space[1], whiteSpace: "nowrap", fontSize: vars.font.size.xs,
  selectors: { "&:has(input:disabled)": { opacity: 0.5 } },
});
