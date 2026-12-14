import { motion } from "./motion";
import { startupBackground } from "./startup";
import { createTheme, globalStyle } from "@vanilla-extract/css";
import { vars } from "./contract.css";

export { vars };

export const panelColors = {
  [vars.color.bg]: vars.panel.bg,
  [vars.color.surface]: vars.panel.surface,
  [vars.color.text]: vars.panel.text,
  [vars.color.textMuted]: vars.panel.textMuted,
  [vars.color.border]: vars.panel.border,
  [vars.color.raised]: vars.panel.raised,
  [vars.color.selected]: vars.panel.selected,
};

export const themeClass = createTheme(vars, {
  scheme: "dark",
  panel: {
    bg:"#211f1d", surface:"#2b2926", text:"#eeeae3", textMuted:"#b5afa6",
    border:"#181715", raised:"#34312d", selected:"#403b35",
  },
  contrast: { text:"#ffffff", muted:"#e8e6e0", line:"#b9b6af", focus:"#a1ffe0" },
  color: {
    bg: startupBackground,
    surface: "#383634",
    text: "#e6e8ee",
    textMuted: "#9aa1b1",
    accent: "#BEF224",
    accentCalm: "#CEF55B",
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
    slide: motion.toggle, ease: motion.spring, composer: "44rem",
    sidebar: "16.75rem", terminalRow: "2.5rem",
    icon: "1rem", smallIcon: "0.8125rem", compact: "1.625rem", target: "2rem", touchTarget: "2.75rem", check: "1.0625rem",
    stroke: "1px", ring: "2px", radius: "0.8rem", tipWidth: "22rem", duration: motion.feedback,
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

globalStyle(":root", { colorScheme: vars.scheme });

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
};

/** Default background sent in terminal runs, used to distinguish explicit ANSI fills. */
export const terminalDefaultBackground = "#16181d";
