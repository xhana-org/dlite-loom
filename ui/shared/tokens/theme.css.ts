import { lightStartupBackground, startupBackground } from "./startup";
import { assignVars, createGlobalVar, createTheme, globalStyle } from "@vanilla-extract/css";
import { vars } from "./contract.css";
import { breakpoint } from "./responsive";

export { vars };

/** How far a finger has pulled a bottom sheet down; non-inherited so each touchmove restyles only the sheet. */
export const sheetPull = createGlobalVar("sheet-pull", { syntax: "<length>", inherits: false, initialValue: "0px" });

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
  contrast: { text: "#ffffff", textMuted: "#e4e1db" },
  color: {
    bg: startupBackground,
    surface: "#252424",
    surfaceLight: "#222121",
    raised: "#282828",
    hover: "#343332",
    selected: "#41403F",
    border: "#3E3E3E",
    text: "#ECE9E4",
    textMuted: "#A39E96",
    onAccent: "#1F1E1E",
    white: "#ffffff",
    accent: "#B5D14F",
    success: "#48d581",
    warning: "#ebbe79",
    danger: "#ff9299",
  },
  palette: {
    mint: "#69d9b9",
    gold: "#ebbe79",
    violet: "#bd9df9",
    sky: "#6cb6e8",
  },
  git: {
    added: "#8ccf7e",
    removed: "#f2878f",
    addedBg: "#8ccf7e1a",
    removedBg: "#f2878f1a",
  },
  markdown: {
  heading: "#C47A49", 
  strong:  "#EEEEEE", 
  marker:  "#E7D8D5", 
  code:    "#A2B962", 
  del:     "#E95362", 
  quote:   "#B5D14F", 
  link:    "#98C2D8", 
  },
  mermaid: {
    node: "#B5D14F",
    line: "#DDD8D8",
    label: "#B3B3B3",
    cluster: "#bd9df9",
    actor: "#69d9b9",
    note: "#ebbe79",
  },
  terminal: {
    fg: "#e6e8ee",
    black: "#16181d",
    red: "#ef767f",
    green: "#69d9b9",
    yellow: "#ebbe79",
    blue: "#6ea8fe",
    magenta: "#bd9df9",
    cyan: "#61cddc",
    white: "#d0d4df",
    brightBlack: "#858d9e",
    brightRed: "#ff9299",
    brightGreen: "#93efbe",
    brightYellow: "#ffda90",
    brightBlue: "#94bfff",
    brightMagenta: "#dbbaff",
    brightCyan: "#9beeef",
    brightWhite: "#ffffff",
  },
  icon: standard.icon,
  stroke: { 1: "1px", 2: "2px", 4: "4px" },
  shadow: { float: "0 1px 2px rgb(0 0 0 / .16), 0 2px 6px rgb(0 0 0 / .14), 0 4px 12px rgb(0 0 0 / .1)" },
  glass: {
    blur: {
      veil: "blur(2px)",
      sm: "blur(6px)",
      md: "blur(8px)",
      lg: "blur(10px)",
      xl: "blur(12px)",
    },
    scrim: `rgb(from ${startupBackground} r g b / 0.76)`,
  },
  motion: {
    duration: { fast: `${ms.fast}ms`, enter: `${ms.enter}ms`, base: `${ms.base}ms`, slow: `${ms.slow}ms`, loop: "1.2s" },
    ease: { standard: "cubic-bezier(.25,.1,.25,1)", out: easeOut, inOut: "cubic-bezier(.42,0,.58,1)" },
  },
  layout: { sidebar: "268px", sidebarMedium: "244px", composer: "704px", dialogNav: "196px", menu: "180px" },
  container: {
    sm: fit(384), md: fit(448), lg: fit(512), "2xl": fit(672), "3xl": fit(768), "4xl": fit(896), "5xl": fit(1024),
  },
  font: {
    family: {
      ui: "system-ui, 'Segoe UI', sans-serif",
      // Windows' own `monospace` draws Hangul in a wide bitmap-era face.
      mono: "'Cascadia Code', Consolas, 'Malgun Gothic', monospace",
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
globalStyle(":where(svg.lucide)", { strokeWidth: 1.5 });

const gray = (color: string) => "hsl(from " + color + " h 0% l)";
/** Gray (hue-free) text for long-form reading surfaces: document body, inspector fields, divider handles. */
export const neutral = {
  muted: gray(vars.color.textMuted),
  text: gray(vars.color.text),
};

/** Light mode override on `:root` (`data-theme="light"`, set from appearance.theme).
 *  Elements that carry `themeClass` directly (such as webgate and `#000000` splash overlays) keep the dark tokens. */
globalStyle(':root[data-theme="light"]', {
  vars: {
    [vars.scheme]: "light",
    ...assignVars(vars.contrast, { text: "#000000", textMuted: "#33312E" }),
    ...assignVars(vars.color, {
      bg: lightStartupBackground,
      surface: "#F2F2EE",
      surfaceLight: "#E4E4DE",
      raised: "#E7E3DD",
      hover: "#E1DDD5",
      selected: "#D7D2C8",
      border: "#CAC6BF",
      text: "#241F1D",
      textMuted: "#6C6A67",
      onAccent: "#FFFFFF",
      white: "#ffffff",
      accent: "#5E7812",
      success: "#1BC065",
      warning: "#D38818",
      danger: "#D13B47",
    }),
    ...assignVars(vars.palette, {
      mint: "#15A581",
      gold: "#D88C19",
      violet: "#6E48BA",
      sky: "#1F78B4",
    }),
    ...assignVars(vars.git, {
      added: "#409D44",
      removed: "#C63643",
      addedBg: "#2E7D3218",
      removedBg: "#C6364318",
    }),
    ...assignVars(vars.markdown, {
      heading: "#A65726",
      strong: "#141312",
      marker: "#756865",
      code: "#556E15",
      del: "#C93242",
      quote: "#627D16",
      link: "#246D94",
    }),
    ...assignVars(vars.mermaid, {
      node: "#627D16",
      line: "#57534E",
      label: "#57534E",
      cluster: "#7C4DD9",
      actor: "#0F8A6B",
      note: "#B37414",
    }),
    ...assignVars(vars.terminal, {
      fg: "#241F1D",
      black: "#241F1D",
      red: "#ef767f",
      green: "#189872",
      yellow: "#CC8B18",
      blue: "#2B6FD6",
      magenta: "#9B74E6",
      cyan: "#148B9C",
      white: "#4B4744",
      brightBlack: "#797774",
      brightRed: "#E0626E",
      brightGreen: "#128562",
      brightYellow: "#BC7B10",
      brightBlue: "#2462C2",
      brightMagenta: "#8B5FD6",
      brightCyan: "#0E7B8C",
      brightWhite: "#1F1D1D",
    }),
    ...assignVars(vars.shadow, {
      float: "0 1px 2px rgb(0 0 0 / .08), 0 4px 12px rgb(0 0 0 / .08), 0 10px 24px rgb(0 0 0 / .06)",
    }),
    [vars.glass.scrim]: "rgb(0 0 0 / 0.36)",
  },
});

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
