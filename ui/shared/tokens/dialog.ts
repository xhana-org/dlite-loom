import { tint } from "./color";
import { sheetPull, vars } from "./theme.css";

const { color, motion, radius, size, space } = vars;

/** Unified modal backdrop scrim for every `<dialog>` across the app. */
export const dialogScrim = {
  background: vars.glass.scrim,
} as const;

/** Shared pull-down gesture transform & transition rules for mobile bottom sheets. */
export const bottomSheetPull = () => ({
  transform: `translateY(${sheetPull})`,
  transition: `transform ${motion.duration.base} ${motion.ease.out}`,
});

/** Shared pull-down selector overrides (`data-pulling` follows the finger; `data-leaving` slides out). */
export const bottomSheetPullSelectors = {
  "&[data-pulling]": {
    transition: "none",
    willChange: "transform",
    WebkitBackdropFilter: "none",
    backdropFilter: "none",
  },
  "&[data-leaving]": {
    transform: "translateY(100%)",
    willChange: "transform",
    WebkitBackdropFilter: "none",
    backdropFilter: "none",
  },
} as const;

/** Shared top drag-handle pill shown on mobile bottom sheets. */
export const bottomSheetGrabber = {
  display: "none",
  flex: "0 0 auto",
  alignSelf: "center",
  width: size[10],
  height: size[1],
  marginTop: space[2],
  borderRadius: radius.full,
  background: tint(color.text, 22),
} as const;
