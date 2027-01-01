import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { glassSurface } from "../../../shared/tokens/glass";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";
import { sessionGutter } from "../Session.css";

const { color, font, icon, motion, radius, size, space } = vars;
const { compact, touch } = responsive;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

/** Edge to edge under the terminal; its lists open over the terminal, so they never move it. */
export const bar = style({
  position: "relative",
  flexShrink: 0,
  marginInline: `calc(-1 * ${sessionGutter})`,
  padding: space[2],
  background: color.surface,
});

/** Inline pill variant used in Git's header bar (desktop) and glassmorphism footer (mobile). */
export const capsule = style({
  position: "relative",
  flex: "1 1 14em",
  display: "flex",
  alignItems: "center",
  minWidth: 0,
  height: size[9],
  padding: space[1],
  border: "none",
  borderRadius: radius.full,
  background: color.surface,
  transition: `background ${ease}`,
  selectors: {
    "&:focus-within": { background: color.raised },
  },
  "@media": {
    [compact]: {
      flex: "1 1 auto",
      height: size[12],
      pointerEvents: "auto",
      ...glassSurface(),
    },
  },
});

export const form = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  margin: 0,
});
globalStyle(`${capsule} > ${form}`, {
  flex: 1,
  minWidth: 0,
  height: "100%",
  gap: space[1],
});

export const toggle = style({});
globalStyle(`button.${toggle}${toggle}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[10],
  height: size[10],
  padding: 0,
  border: "none",
  borderRadius: radius.lg,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  touchAction: "manipulation",
});
globalStyle(`button.${toggle}${toggle}:enabled:hover`, { background: tint(color.text, 8), color: color.text });
globalStyle(`button.${toggle}${toggle}[aria-expanded=true]`, { background: tint(color.text, 8), color: color.accent });
globalStyle(`button.${toggle}${toggle}:disabled`, { opacity: 0.4, cursor: "default" });
globalStyle(`button.${toggle}${toggle}[aria-label] > svg.lucide`, { width: icon.xl, height: icon.xl });

globalStyle(`${capsule} button.${toggle}${toggle}`, {
  alignSelf: "stretch",
  width: "auto",
  height: "auto",
  aspectRatio: "1 / 1",
  borderRadius: radius.full,
});
globalStyle(`${capsule} button.${toggle}${toggle}[aria-label] > svg.lucide`, {
  width: icon.md,
  height: icon.md,
  "@media": { [compact]: { width: icon.xl, height: icon.xl } },
});

export const send = style({});
globalStyle(`button.${send}${send}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[10],
  height: size[10],
  padding: 0,
  border: "none",
  borderRadius: radius.lg,
  background: color.accent,
  color: color.onAccent,
  cursor: "pointer",
  touchAction: "manipulation",
});
globalStyle(`button.${send}${send}:enabled:hover`, { background: color.accent, color: color.onAccent, filter: "brightness(1.08)" });
globalStyle(`button.${send}${send}:disabled`, { opacity: 0.4, cursor: "default" });
globalStyle(`button.${send}${send}[aria-label] > svg.lucide`, { width: icon.xl, height: icon.xl });

globalStyle(`${capsule} button.${send}${send}`, {
  alignSelf: "stretch",
  width: "auto",
  height: "auto",
  aspectRatio: "1 / 1",
  borderRadius: radius.full,
});
globalStyle(`${capsule} button.${send}${send}[aria-label] > svg.lucide`, {
  width: icon.md,
  height: icon.md,
  "@media": { [compact]: { width: icon.xl, height: icon.xl } },
});

/** The field with its clear button inside, at the right end. */
export const entry = style({ position: "relative", display: "flex", flex: 1, minWidth: 0 });
globalStyle(`${capsule} ${entry}`, { height: "100%" });

export const clear = style({});
globalStyle(`button.${clear}${clear}`, {
  position: "absolute",
  insetBlock: 0,
  right: space[1],
  display: "grid",
  placeItems: "center",
  width: size[10],
  height: "100%",
  padding: 0,
  border: "none",
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  touchAction: "manipulation",
});
globalStyle(`button.${clear}${clear}:enabled:hover`, { background: "transparent", color: color.text });
globalStyle(`button.${clear}${clear}[aria-label] > svg.lucide`, { width: icon.md, height: icon.md });
globalStyle(`${capsule} button.${clear}${clear}`, {
  right: 0,
  width: "auto",
  aspectRatio: "1 / 1",
});

export const field = style({});
globalStyle(`input.${field}${field}`, {
  flex: 1,
  minWidth: 0,
  height: size[10],
  padding: `0 calc(${size[10]} + ${space[1]}) 0 ${space[3]}`,
  border: "none",
  borderRadius: radius.md,
  outline: "none",
  background: color.bg,
  color: color.text,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
});
globalStyle(`${capsule} input.${field}${field}`, {
  height: "100%",
  padding: `0 ${size[7]} 0 ${space[1.5]}`,
  borderRadius: 0,
  background: "transparent",
  "@media": {
    [compact]: { padding: `0 ${size[10]} 0 ${space[1.5]}` },
    [touch]: { fontSize: `max(16px, ${font.size.sm})` },
  },
});
// Hidden typing (a password prompt) shows as dots; the field stays text, so no password manager steps in.
globalStyle(`input.${field}${field}[data-secret]`, { WebkitTextSecurity: "disc" } as Record<string, string>);
globalStyle(`input.${field}${field}::placeholder`, { color: color.textMuted });
globalStyle(`input.${field}${field}:disabled`, { opacity: 0.5 });
