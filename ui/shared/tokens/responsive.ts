const medium = 768;
const expanded = 1024;

export const responsive = {
  compact: `(width < ${medium}px)`,
  medium: `(${medium}px <= width < ${expanded}px)`,
  expanded: `(width >= ${expanded}px)`,
  mediumUp: `(width >= ${medium}px)`,
  touch: "(pointer: coarse)",
  hover: "(hover: hover)",
  reducedMotion: "(prefers-reduced-motion: reduce)",
} as const;
