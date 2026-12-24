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

const glassElevation = "0 4px 16px rgb(0 0 0 / .22)";

/** Shared frosted-glass surface recipe: translucent fill, backdrop blur, 0.5px hairline rim, and top-left specular highlight. */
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
    highlightAlpha = 14,
    shadow = glassElevation,
  } = opts;
  const rim = `inset 0 0 0 0.5px ${tint(vars.color.text, borderAlpha)}`;
  const specular = `inset 0.5px 0.5px 0 0 ${tint(vars.color.text, highlightAlpha)}`;
  return {
    background: `rgb(from ${base} r g b / ${alpha})`,
    ...backdropBlur(blur),
    border: "none",
    boxShadow: shadow ? `${shadow}, ${rim}, ${specular}` : `${rim}, ${specular}`,
  };
};
