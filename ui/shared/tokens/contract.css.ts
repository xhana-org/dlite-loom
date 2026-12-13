import { createThemeContract } from "@vanilla-extract/css";

export const vars = createThemeContract({
  color: {
    bg: null,
    surface: null,
    text: null,
    textMuted: null,
    accent: null,
    border: null,
    raised: null,
    selected: null,
    danger: null,
    mint: null,
    gold: null,
    violet: null,
  },
  control: {
    dropdownHeight: null, dropdownWidth: null,
    line: null, hover: null, active: null, focus: null, ink: null, shadow: null,
    slide: null, ease: null, composer: null,
    sidebar: null, terminalRow: null,
    icon: null, smallIcon: null, compact: null, target: null, touchTarget: null, check: null, stroke: null, ring: null,
    radius: null, tipWidth: null, duration: null,
  },
  font: {
    family: { ui: null, mono: null },
    size: { sm: null, md: null, lg: null },
  },
  space: { hair: null, tight: null, inset: null, xs: null, sm: null, md: null, lg: null },
  radius: { pill: null, panel: null, sm: null, md: null },
});
