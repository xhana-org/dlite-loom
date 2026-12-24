import { tint } from "./color";
import { vars } from "./theme.css";

/**
 * Emits `-webkit-backdrop-filter` before `backdrop-filter` so Vite 8 (LightningCSS)
 * preserves both the WebKit prefix and the standard property in production builds.
 */
export const backdropBlur = (filter: string) => ({
  WebkitBackdropFilter: filter,
  backdropFilter: filter,
});

/** Shared frosted-glass surface recipe: translucent fill, backdrop blur, hairline border, and specular top highlight. */
export const glassSurface = (opts: {
  base?: string;
  alpha?: number;
  blur?: string;
  borderAlpha?: number;
  highlightAlpha?: number;
  shadow?: string | false;
} = {}) => {
  const {
    base = vars.color.surface,
    alpha = 0.72,
    blur = vars.glass.blur.lg,
    borderAlpha = 12,
    highlightAlpha = 10,
    shadow = vars.shadow.float,
  } = opts;
  const inset = `inset 0 1px 0 ${tint(vars.color.text, highlightAlpha)}`;
  return {
    background: `rgb(from ${base} r g b / ${alpha})`,
    ...backdropBlur(blur),
    border: `${vars.stroke[1]} solid ${tint(vars.color.text, borderAlpha)}`,
    boxShadow: shadow ? `${shadow}, ${inset}` : inset,
  };
};
