import { createThemeContract } from "@vanilla-extract/css";

/**
 * Which group a value comes from is decided by the CSS property, never by judgment:
 *   padding, margin, gap, inset / top / right / bottom / left   → space
 *   width / height (min-, max-) of controls, rows, hit areas     → size
 *   width / height of an svg icon or checkbox                     → icon
 *   width of a dialog, sheet, popover, text column                → container (already capped at 92vw)
 *   height of a dialog: literal min(<px>, <n>dvh); Tailwind has no max-h scale either
 *   width of the app's own regions (sidebar, composer)            → layout
 *   border / outline / ring thickness                             → stroke
 *   z-index → zIndex, font-weight → font.weight, font-size → font.size, border-radius → radius
 * Numbers in another unit (em, %, vw, dvh) stay literal: they are relative by intent.
 * Every group holds only the steps in use. A step that is missing is a choice to make with a human, not a literal to write.
 *
 * Accessibility settings override tokens; a literal value never follows them:
 *   text size, whole app (appearance.textSize, textSizes in theme.css.ts): font.size.*, icon.*, space.*
 *     The terminal view is apart: its text is terminal.fontSize px, not a token.
 *   contrast, whole app (appearance.highContrast): color.text, color.textMuted
 */
export const vars = createThemeContract({
  scheme: null,
  /** Values the contrast mode swaps into color.text and color.textMuted. Never referenced directly. */
  contrast: { text: null, textMuted: null },
  /**
   * Fills    bg: app backdrop · surface: panels, cards, popovers, menus, toolbars, toasts · surfaceLight: cards or layers nested inside a surface
   *          raised: monotone buttons and controls · hover: control or row under the pointer · selected: selected or active item
   * Edges    border: region dividers, panels, cards, dialogs, menus, and controls
   * Text     text · textMuted · onAccent: text on an accent fill · white: icons on a palette fill
   * Signals  accent: the one emphasis color (primary fill, live state, selection outline, focus)
   *          success: healthy/online/saved · warning: caution/pending/partial · danger: errors, offline, destructive actions
   */
  color: {
    bg: null,
    surface: null,
    surfaceLight: null,
    raised: null,
    hover: null,
    selected: null,
    border: null,
    text: null,
    textMuted: null,
    onAccent: null,
    white: null,
    accent: null,
    success: null,
    warning: null,
    danger: null,
  },
  /** Categorical hues for data only (syntax highlighting, git file kinds, graph node kinds); never a UI state. */
  palette: { mint: null, gold: null, violet: null, sky: null },
  /** Line changes wherever a diff shows: added/removed are text (+/− counts, signs, change letters,
   * diff syntax), addedBg/removedBg fill the changed lines. */
  git: { added: null, removed: null, addedBg: null, removedBg: null },
  /** Dedicated prose tokens for AI Markdown output (independent of UI state colors). */
  markdown: {
    strong: null,
    link: null,
    code: null,
    heading: null,
    marker: null,
    quote: null,
    del: null,
  },
  /** Accent colors for Mermaid diagrams (surfaces and text follow `color.*`). */
  mermaid: {
    node: null,
    line: null,
    label: null,
    cluster: null,
    actor: null,
    note: null,
  },
  /** ANSI 16-color foreground palette + default ink for terminal runs on the theme backdrop. */
  terminal: {
    fg: null,
    black: null,
    red: null,
    green: null,
    yellow: null,
    blue: null,
    magenta: null,
    cyan: null,
    white: null,
    brightBlack: null,
    brightRed: null,
    brightGreen: null,
    brightYellow: null,
    brightBlue: null,
    brightMagenta: null,
    brightCyan: null,
    brightWhite: null,
  },
  icon: { sm: null, md: null, lg: null, xl: null },
  /** Tailwind border-* widths: key = px. */
  stroke: { 1: null, 2: null, 4: null },
  shadow: { float: null },
  /** Backdrop-filter presets and modal scrim for frosted-glass surfaces and dialogs. */
  glass: {
    blur: { veil: null, sm: null, md: null, lg: null, xl: null },
    scrim: null,
  },
  motion: {
    duration: { fast: null, enter: null, base: null, slow: null, loop: null },
    ease: { standard: null, out: null, inOut: null },
  },
  /** Widths of the app's own regions, shared by more than one file. */
  layout: { sidebar: null, sidebarMedium: null, composer: null, dialogNav: null, menu: null },
  /** Tailwind max-w-* names and px, each capped at 92vw: the width of a dialog, sheet, popover or text column. */
  container: { sm: null, md: null, lg: null, "2xl": null, "3xl": null, "4xl": null, "5xl": null },
  font: {
    family: { ui: null, mono: null },
    /** Tailwind text-* names; Tailwind's px up to the medium breakpoint, slightly larger toward wide. */
    size: { xs: null, sm: null, base: null },
    /** Tailwind font-* names and values. */
    weight: { normal: null, medium: null, semibold: null, bold: null },
  },
  /**
   * space and size share Tailwind's spacing scale: key n = n × 4px (space[2] = p-2 = 8px, size[8] = h-8 = 32px).
   * space: fixed px at every viewport; n × 4px at the default text size, scaled with the text-size step.
   * size:  n × 4px up to the medium breakpoint, rising to n × 4.5px at the wide breakpoint.
   */
  space: { 0.5: null, 1: null, 1.5: null, 2: null, 2.5: null, 3: null, 3.5: null, 4: null, 5: null, 6: null, 8: null, 12: null, 14: null },
  size: { 1: null, 1.5: null, 2: null, 3.5: null, 4.5: null, 5.5: null, 6.5: null, 7: null, 8: null, 9: null, 10: null, 12: null },
  /** Stacking layers, lowest first. under/raised/above order siblings inside one component. */
  zIndex: { under: null, raised: null, above: null, toast: null, scrim: null, drawer: null, popover: null, banner: null },
  /** Tailwind rounded-* names and px. */
  radius: { xs: null, sm: null, md: null, lg: null, xl: null, "2xl": null, "3xl": null, full: null },
});
