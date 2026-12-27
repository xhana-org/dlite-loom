/** Viewport widths in px (Tailwind md / lg / 2xl). The only breakpoints: media queries and fluid tokens both read these. */
export const breakpoint = { medium: 768, expanded: 1024, wide: 1536 } as const;
const { medium, expanded } = breakpoint;

export const responsive = {
  compact: `(width < ${medium}px)`,
  medium: `(${medium}px <= width < ${expanded}px)`,
  /** Compact + tablet: sidebar collapses into the overlay drawer so split-screen layouts keep their width. */
  drawer: `(width < ${expanded}px)`,
  expanded: `(width >= ${expanded}px)`,
  mediumUp: `(width >= ${medium}px)`,
  touch: "(pointer: coarse)",
  hover: "(hover: hover)",
  /** Mouse or trackpad: hover-capable and precise. */
  finePointer: "(hover: hover) and (pointer: fine)",
  reducedMotion: "(prefers-reduced-motion: reduce)",
} as const;

/** The width of the box a view is drawn in (its nearest `containerType` ancestor), whatever the window's. */
export const container = { narrow: "(width < 480px)" } as const;
