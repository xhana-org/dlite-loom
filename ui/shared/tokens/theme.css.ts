import { createTheme } from "@vanilla-extract/css";
import { vars } from "./contract.css";

export { vars };

export const charcoal = {
  [vars.color.bg]:"#211f1d", [vars.color.surface]:"#2b2926",
  [vars.color.text]:"#eeeae3", [vars.color.textMuted]:"#b5afa6",
  [vars.color.accent]:vars.color.mint, [vars.color.border]:"#181715",
  [vars.color.raised]:"#34312d", [vars.color.selected]:"#403b35",
};

export const themeClass = createTheme(vars, {
  color: {
    bg: "#292826",
    surface: "#383634",
    text: "#e6e8ee",
    textMuted: "#9aa1b1",
    accent: "#C8C7C6",
    border: "#1F1D1C",
    raised: "#32302F",
    selected: "#353534",
    danger: "#ff9299",
    mint: "#69d9b9",
    gold: "#ebbe79",
    violet: "#bd9df9",
  },
  control: {
    dropdownHeight: "min(55dvh, 22em)", dropdownWidth: "min(92vw, 32rem)",
    line: "#514c45", hover: "#423e38", active: "#263e36", focus: "#91ebcf",
    ink: "#142d27", shadow: "0 8px 28px #14120f52",
    slide: "380ms", ease: "cubic-bezier(.22,1.12,.32,1)", composer: "44rem",
    sidebar: "16.75rem", terminalRow: "2.5rem",
    icon: "1rem", smallIcon: "0.8125rem", compact: "1.625rem", target: "2rem", touchTarget: "2.75rem", check: "1.0625rem",
    stroke: "1px", ring: "2px", radius: "0.8rem", tipWidth: "22rem", duration: "130ms",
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
  space: { hair: "2px", tight: "6px", inset: "10px", xs: "4px", sm: "8px", md: "12px", lg: "20px" },
  radius: { pill: "999rem", panel: "1.375rem", sm: "4px", md: "8px" },
});

const gray = (color: string) => "hsl(from " + color + " h 0% l)";
export const neutral = {
  surface: gray(vars.color.surface),
  raised: gray(vars.color.raised),
  border: gray(vars.color.border),
  muted: gray(vars.color.textMuted),
  text: gray(vars.color.text),
};
export const accessible = {
  type: { sm:"1rem", md:"1.125rem", lg:"1.25rem" },
  contrast: { text:"#ffffff", muted:"#e8e6e0", line:"#b9b6af", focus:"#a1ffe0" },
};

/** Default background sent in terminal runs, used to distinguish explicit ANSI fills. */
export const terminalDefaultBackground = "#16181d";
