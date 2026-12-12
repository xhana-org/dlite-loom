import { createTheme } from "@vanilla-extract/css";
import { vars } from "./contract.css";

export { vars };

export const themeClass = createTheme(vars, {
  color: {
    bg: "#20201E",
    surface: "#31302E",
    text: "#e6e8ee",
    textMuted: "#9aa1b1",
    accent: "#6ea8fe",
    border: "#383e4c",
    raised: "#292e39",
    selected: "#413A32",
    danger: "#ff9299",
    mint: "#69d9b9",
    gold: "#ebbe79",
    violet: "#bd9df9",
  },
  font: {
    family: {
      ui: "system-ui, 'Segoe UI', sans-serif",
      mono: "'Cascadia Code', Consolas, monospace",
    },
    size: {
      sm: "clamp(0.75rem, 0.7rem + 0.2vw, 0.8125rem)",
      md: "clamp(0.875rem, 0.82rem + 0.25vw, 0.9375rem)",
      lg: "clamp(1rem, 0.94rem + 0.3vw, 1.125rem)",
    },
  },
  space: { xs: "4px", sm: "8px", md: "12px", lg: "20px" },
  radius: { sm: "4px", md: "8px" },
});

const gray = (color: string) => "hsl(from " + color + " h 0% l)";
export const neutral = {
  surface: gray(vars.color.surface),
  raised: gray(vars.color.raised),
  border: gray(vars.color.border),
  muted: gray(vars.color.textMuted),
  text: gray(vars.color.text),
};
