import { createThemeContract } from "@vanilla-extract/css";

export const vars = createThemeContract({
  color: {
    bg: null,
    surface: null,
    text: null,
    textMuted: null,
    accent: null,
    border: null,
  },
  font: {
    family: { ui: null, mono: null },
    size: { sm: null, md: null, lg: null },
  },
  space: { xs: null, sm: null, md: null, lg: null },
  radius: { sm: null, md: null },
});
