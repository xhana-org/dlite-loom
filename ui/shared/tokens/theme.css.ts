import { startupBackground } from "./startup";
import { assignVars, createTheme, globalStyle } from "@vanilla-extract/css";
import { vars } from "./contract.css";
import { breakpoint } from "./responsive";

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

/** min px up to the medium breakpoint, rising linearly to max px at the wide breakpoint. */
const fluid = (min: number, max: number) => {
  const { medium, wide } = breakpoint;
  const slope = (max - min) / (wide - medium);
  const base = min - slope * medium;
  return `clamp(${min}px, ${+base.toFixed(2)}px + ${+(slope * 100).toFixed(3)}vw, ${max}px)`;
};
const grow = (step: number) => fluid(step * 4, step * 4.5);
/** Tailwind max-w px, but never wider than the viewport less a 4% margin each side. */
const fit = (px: number) => `min(${px}px, 92vw)`;

/**
 * Text-size ladder, one row per step of the appearance.textSize setting (0–3; the policy's default is 1).
 * A step swaps font.size, icon and space as one set. Small type grows first, and every row stays strictly ascending.
 * The theme itself uses row 1, so the default screen and this table cannot disagree.
 */
const spaceSteps = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 8, 12, 14] as const;
const spaceRow = (px: readonly number[]) =>
  Object.fromEntries(spaceSteps.map((step, i) => [step, `${px[i]}px`])) as Record<(typeof spaceSteps)[number], string>;
const textSizes = [
  {
    font: { xs: fluid(11, 12), sm: fluid(13, 14), base: fluid(15, 17) },
    icon: { sm: "12px", md: "15px", lg: "16px", xl: "19px" },
    space: spaceRow([2, 4, 6, 7, 9, 11, 13, 15, 18, 22, 29, 44, 51]),
  },
  {
    font: { xs: fluid(12, 13), sm: fluid(14, 15), base: fluid(16, 18) },
    icon: { sm: "13px", md: "16px", lg: "17px", xl: "20px" },
    space: spaceRow([2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 32, 48, 56]),
  },
  {
    font: { xs: fluid(13, 14), sm: fluid(15, 16), base: fluid(17, 19) },
    icon: { sm: "14px", md: "17px", lg: "18px", xl: "21px" },
    space: spaceRow([2, 4, 7, 9, 11, 13, 15, 17, 22, 26, 35, 52, 61]),
  },
  {
    font: { xs: fluid(14, 15), sm: fluid(16, 17), base: fluid(18, 20) },
    icon: { sm: "15px", md: "18px", lg: "19px", xl: "22px" },
    space: spaceRow([2, 5, 7, 9, 12, 14, 16, 19, 23, 28, 37, 56, 65]),
  },
];
const standard = textSizes[1]!;

/** Durations in ms: CSS reads them through vars.motion, element.animate() through animation. */
const ms = { fast: 130, enter: 180, base: 240, slow: 380 } as const;
const easeOut = "cubic-bezier(.22,.8,.22,1)";
export const animation = {
  expand: { duration: ms.base, easing: easeOut },
  enter: { duration: ms.enter, easing: easeOut },
} as const;

export const themeClass = createTheme(vars, {
  scheme: "dark",
  panel: {
    bg:"#1A1919", surface:"#272626", text:"#eeeae3", textMuted:"#b5afa6",
    border:"#181715", raised:"#302E2C", selected:"#403b35",
  },
  contrast: { text:"#ffffff", muted:"#e8e6e0", line:"#b9b6af", focus:"#a1ffe0" },
  color: {
    bg: startupBackground,
    surface: "#252525",
    text: "#e6e8ee",
    textMuted: "#666A72",
    accent: "#B5D14F",
    border: "#2E2C2C",
    raised: "#32302F",
    selected: "#494747",
    danger: "#ff9299",
    connected: "#48d581",
    disconnected: "#ff6464",
    mint: "#69d9b9",
    gold: "#ebbe79",
    violet: "#bd9df9",
    line: "#514c45",
    hover: "#363434",
    active: "#4D4645",
    focus: "#91ebcf",
    ink: "#2B2727",
  },
  git: {
    added: "#8ccf7e",
    removed: "#f2878f",
    addedBg: "#8ccf7e1a",
    removedBg: "#f2878f1a",
  },
  markdown: {
    strong: "#d8915c",
    link: "#74b8e6",
    code: "#c4ddd3",
    heading: "#d3e0a3",
    marker: "#9db060",
    quote: "#c98b5b",
    del: "#c9858a",
  },
  icon: standard.icon,
  stroke: { 1: "1px", 2: "2px", 4: "4px" },
  shadow: { float: "0 8px 28px #14120f52" },
  motion: {
    duration: { fast: `${ms.fast}ms`, enter: `${ms.enter}ms`, base: `${ms.base}ms`, slow: `${ms.slow}ms`, loop: "1.2s" },
    ease: { standard: "cubic-bezier(.25,.1,.25,1)", out: easeOut, inOut: "cubic-bezier(.42,0,.58,1)" },
  },
  layout: { sidebar: "268px", sidebarMedium: "244px", composer: "704px", dialogNav: "168px", menu: "180px" },
  container: {
    sm: fit(384), md: fit(448), lg: fit(512), "2xl": fit(672), "3xl": fit(768), "4xl": fit(896), "5xl": fit(1024),
  },
  font: {
    family: {
      ui: "system-ui, 'Segoe UI', sans-serif",
      mono: "'Cascadia Code', Consolas, monospace",
    },
    size: standard.font,
    weight: { normal: "400", medium: "500", semibold: "600", bold: "700" },
  },
  space: standard.space,
  size: { 1: grow(1), 1.5: grow(1.5), 2: grow(2), 3.5: grow(3.5), 4.5: grow(4.5), 5.5: grow(5.5), 6.5: grow(6.5), 7: grow(7), 8: grow(8), 9: grow(9), 10: grow(10), 12: grow(12) },
  zIndex: { under: "-1", raised: "1", above: "2", toast: "5", scrim: "30", drawer: "31", popover: "50", banner: "1000" },
  radius: { xs: "2px", sm: "4px", md: "6px", lg: "8px", xl: "12px", "2xl": "16px", "3xl": "24px", full: "9999px" },
});

globalStyle(":root", { colorScheme: vars.scheme });

const gray = (color: string) => "hsl(from " + color + " h 0% l)";
/** Gray (hue-free) text for long-form reading surfaces: document body, inspector fields, divider handles. */
export const neutral = {
  muted: gray(vars.color.textMuted),
  text: gray(vars.color.text),
};

/** The whole app follows the step on the root (`data-text-size`, set from appearance.textSize). */
textSizes.forEach((step, level) =>
  globalStyle(`:root[data-text-size="${level}"]`, {
    vars: {
      ...assignVars(vars.font.size, step.font),
      ...assignVars(vars.icon, step.icon),
      ...assignVars(vars.space, step.space),
    },
  }));

/** Default background sent in terminal runs, used to distinguish explicit ANSI fills. */
export const terminalDefaultBackground = "#16181d";
