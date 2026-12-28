import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import logoImage from "../dlite-loom.png";
import { GLOW_MS, splashBackground } from "../tokens/startup";
import { neutral, vars } from "../tokens/theme.css";

// What is there until a desktop's screen is: the UI (StartScreen.tsx) and the public site's page
// (ui/webgate/page.ts) draw the same, so one takes the other's place unseen.
const { color, font, icon, motion, radius, size, space } = vars;

const still = { "@media": { "(prefers-reduced-motion: reduce)": { animation: "none" } } } as const;

/** Gradually lifts the splash backdrop from pure black (#000) to the app surface (#1F1D1D). */
const backdropLift = keyframes({
  from: { backgroundColor: splashBackground },
  to: { backgroundColor: color.bg },
});

export const lift = style({ animation: `${backdropLift} 900ms ${motion.ease.out} both`, ...still });

export const screen = style({
  flex: 1,
  height: "100%",
  display: "grid",
  placeItems: "center",
  userSelect: "none",
});

export const center = style({ position: "relative", display: "grid", placeItems: "center" });

/** Monochrome silhouette clipped by the logo's alpha channel. */
export const logo = style({
  position: "relative",
  width: "108px",
  height: "108px",
  overflow: "hidden",
  pointerEvents: "none",
  background: `rgb(from ${neutral.text} r g b / 0.16)`,
  mask: `url(${logoImage}) center / contain no-repeat`,
});

/** Softly settles from the larger OS splash icon into the monochrome skeleton mark. */
const logoEnter = keyframes({
  from: { opacity: 0, transform: "scale(1.08)" },
  to: { opacity: 1, transform: "scale(1)" },
});

export const enter = style({ animation: `${logoEnter} ${motion.duration.base} ${motion.ease.out}`, ...still });

/** Sweeps completely off-screen left → right, then pauses off-screen so loop reset is invisible. */
const shimmer = keyframes({
  "0%": { transform: "translateX(-100%)" },
  "72%": { transform: "translateX(100%)" },
  "100%": { transform: "translateX(100%)" },
});

/** Diagonal monochrome skeleton sheen sweeping smoothly across the masked silhouette (`inStep`, startup.ts). */
export const glow = style({
  position: "absolute",
  inset: "-25%",
  willChange: "transform",
  background: `linear-gradient(112deg, transparent 34%, rgb(from ${neutral.text} r g b / 0.18) 44%, rgb(from ${neutral.text} r g b / 0.62) 50%, rgb(from ${neutral.text} r g b / 0.18) 56%, transparent 66%)`,
  animation: `${shimmer} ${GLOW_MS}ms linear infinite`,
  "@media": { "(prefers-reduced-motion: reduce)": { animation: "none", opacity: 0 } },
});

/** Anchored below the logo without shifting the logo's centered position. */
export const below = style({
  position: "absolute",
  top: `calc(100% + ${space[4]})`,
  left: "50%",
  transform: "translateX(-50%)",
  width: "min(20rem, 86vw)",
  display: "grid",
  justifyItems: "center",
  gap: space[3],
});

const flat = {
  display: "inline-flex",
  alignItems: "center",
  maxWidth: "100%",
  minHeight: size[10],
  margin: 0,
  padding: `0 ${space[3]}`,
  border: "none",
  borderRadius: radius.lg,
  background: "transparent",
  color: color.text,
  fontFamily: font.family.ui,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
} as const;
/** The desktop's name; pressed, the others are there to go to. */
export const device = style({ ...flat, gap: space[1.5] });
export const press = style({ ...flat, cursor: "pointer" });
export const name = style({ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
globalStyle(`${device} > svg`, { width: icon.sm, height: icon.sm, flexShrink: 0, opacity: 0.7 });

export const caption = style({
  margin: 0,
  textAlign: "center",
  wordBreak: "keep-all",
  fontSize: font.size.xs,
  color: color.textMuted,
});
