import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { bottomSheetGrabber, bottomSheetPull, bottomSheetPullSelectors, dialogScrim } from "../../shared/tokens/dialog";
import { glassSurface } from "../../shared/tokens/glass";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, size, space, stroke } = vars;
const compact = responsive.compact;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const slideEase = `${motion.duration.base} ${motion.ease.out}`;

const rise = keyframes({ from: { transform: "translateY(100%)" } });
const enter = keyframes({ from: { opacity: 0, transform: "translateY(8px) scale(0.985)" } });

/** The glass sheet of the question sheet: centered on desktop, a full-width bottom sheet on mobile. */
export const sheet = style({
  position: "fixed",
  inset: 0,
  margin: "auto",
  width: `min(calc(100vw - ${space[8]}), 640px)`,
  maxWidth: "100%",
  height: "fit-content",
  maxHeight: "min(720px, 86dvh)",
  padding: 0,
  boxSizing: "border-box",
  overflow: "hidden",
  outline: "none",
  ...glassSurface({ alpha: 0.76, blur: vars.glass.blur.xl, borderAlpha: 13 }),
  color: color.text,
  borderRadius: radius["2xl"],
  selectors: {
    "&[open]": {
      display: "flex",
      flexDirection: "column",
      animation: `${enter} ${motion.duration.enter} ${motion.ease.out}`,
    },
    "&::backdrop": dialogScrim,
  },
  "@media": {
    [responsive.reducedMotion]: {
      selectors: { "&[open]": { animation: "none" } },
    },
    [compact]: {
      inset: "auto 0 0 0",
      width: "100%",
      maxWidth: "none",
      maxHeight: "90dvh",
      border: "none",
      borderTop: `${stroke[1]} solid ${tint(color.text, 14)}`,
      borderRadius: `${radius["3xl"]} ${radius["3xl"]} 0 0`,
      paddingBottom: `env(safe-area-inset-bottom)`,
      ...bottomSheetPull(),
      selectors: {
        "&[open]": { animation: `${rise} ${slideEase}` },
        ...bottomSheetPullSelectors,
      },
    },
    [`${compact} and ${responsive.reducedMotion}`]: {
      transition: "none",
      selectors: { "&[open]": { animation: "none" } },
    },
  },
});

export const grabber = style({
  ...bottomSheetGrabber,
  "@media": {
    [compact]: { display: "block" },
  },
});

export const header = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  flex: "0 0 auto",
  padding: `${space[3]} ${space[5]} ${space[2.5]}`,
  borderBottom: `${stroke[1]} solid ${tint(color.text, 10)}`,
  "@media": {
    [compact]: { padding: `${space[2]} ${space[4]} ${space[2]}` },
  },
});

export const headerIcon = style({
  display: "inline-flex",
  alignItems: "center",
  flex: "none",
  color: color.accent,
});
globalStyle(`${headerIcon} > svg.lucide`, { width: icon.md, height: icon.md });
globalStyle(`${header} > :nth-child(2)`, { marginInlineEnd: "auto", fontWeight: font.weight.semibold });

export const close = style({
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  flex: "none",
  padding: 0,
  border: 0,
  borderRadius: radius.full,
  background: tint(color.text, 6),
  color: color.textMuted,
  cursor: "pointer",
  outline: "none",
  transition: `background ${ease}, color ${ease}`,
  selectors: {
    "&:enabled:hover": { background: tint(color.text, 12), color: color.text },
    "&:focus-visible": { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 40)}` },
  },
  "@media": {
    [compact]: { display: "none" },
  },
});
globalStyle(`${close} > svg.lucide`, { width: icon.md, height: icon.md });

/** Stays on phones, where the close button gives way to the pull-down. */
export const discord = style({
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  flex: "none",
  borderRadius: radius.full,
  background: tint(color.text, 6),
  color: color.textMuted,
  outline: "none",
  transition: `background ${ease}, color ${ease}`,
  selectors: {
    "&:hover": { background: tint(color.text, 12), color: "#5865F2" },
    "&:focus-visible": { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 40)}` },
  },
});
globalStyle(`${discord} > svg`, { width: icon.md, height: icon.md, fill: "currentColor" });

export const body = style({
  display: "flex",
  flexDirection: "column",
  gap: space[3],
  flex: "1 1 auto",
  minHeight: 0,
  overflowY: "auto",
  padding: `${space[4]} ${space[5]} ${space[2]}`,
  scrollbarWidth: "thin",
  "@media": {
    [compact]: { padding: `${space[3]} ${space[4]} ${space[2]}` },
  },
});

/** The one text box, the question sheet's own-answer box. */
export const input = style({
  display: "block",
  width: "100%",
  minHeight: "160px",
  maxHeight: "40dvh",
  boxSizing: "border-box",
  padding: `${space[3]} ${space[3.5]}`,
  border: 0,
  borderRadius: radius.xl,
  background: tint(color.text, 7),
  color: color.text,
  font: "inherit",
  fontSize: font.size.sm,
  lineHeight: 1.5,
  resize: "none",
  fieldSizing: "content",
  outline: "none",
  selectors: {
    "&:focus-visible": { boxShadow: `inset 0 0 0 ${stroke[1]} ${tint(color.text, 25)}` },
    "&::placeholder": { color: color.textMuted },
    "&:disabled": { opacity: 0.6 },
  },
} as Parameters<typeof style>[0]);

export const problem = style({
  margin: 0,
  fontSize: font.size.xs,
  color: color.danger,
});

/** The device toggle on the left, then the picture button and the round send button. */
export const footer = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  flex: "0 0 auto",
  padding: `${space[2]} ${space[5]} ${space[3.5]}`,
  "@media": {
    [compact]: { padding: `${space[2]} ${space[4]} ${space[3]}` },
  },
});

export const deviceRow = style({
  display: "flex",
  alignItems: "center",
  gap: space[2.5],
  minWidth: 0,
  marginInlineEnd: "auto",
});

export const deviceLabel = style({
  fontSize: font.size.xs,
  color: color.text,
  overflowWrap: "anywhere",
});
globalStyle(`${deviceLabel} > small`, { marginInlineStart: space[1], fontSize: "inherit", color: color.textMuted });

export const quiet = style({
  display: "grid",
  placeItems: "center",
  width: size[10],
  height: size[10],
  flex: "none",
  padding: 0,
  border: 0,
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  outline: "none",
  transition: `background ${ease}, color ${ease}`,
  selectors: {
    "&:enabled:hover": { background: tint(color.text, 8), color: color.text },
    "&:disabled": { opacity: 0.4, cursor: "default" },
    "&:focus-visible": { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 40)}` },
  },
});
globalStyle(`${quiet} > svg.lucide`, { width: icon.md, height: icon.md });

/** The question sheet's round accent submit button. */
export const send = style({
  display: "grid",
  placeItems: "center",
  width: size[10],
  height: size[10],
  flex: "none",
  padding: 0,
  border: 0,
  borderRadius: radius.full,
  background: color.accent,
  color: color.onAccent,
  cursor: "pointer",
  outline: "none",
  transition: `opacity ${ease}, filter ${ease}`,
  selectors: {
    "&:enabled:hover": { filter: "brightness(1.08)" },
    "&:disabled": { opacity: 0.35, cursor: "default" },
    "&:focus-visible": { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 40)}` },
  },
  "@media": {
    [compact]: { width: size[12], height: size[12] },
  },
});
globalStyle(`${send} > svg.lucide`, { width: icon.md, height: icon.md, strokeWidth: 2.25 });
