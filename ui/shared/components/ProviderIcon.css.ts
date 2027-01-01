import { style } from "@vanilla-extract/css";
import { vars } from "../tokens/theme.css";

/** The icon's SVG as a `url()`, set by the component. */
export const maskName = "--provider-icon";
const mask = `var(${maskName}) center / contain no-repeat`;

const box = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flex: "none",
  width: "1em",
  height: "1em",
  lineHeight: 1,
} as const;

export const icon = style({ ...box, background: "currentColor", WebkitMask: mask, mask });

export const letter = style({ ...box, fontSize: vars.font.size.xs, fontWeight: vars.font.weight.bold });
