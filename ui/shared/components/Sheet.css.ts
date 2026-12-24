import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { vars } from "../tokens/theme.css";
import { backdrop } from "./Dialog.css";

const { color, radius, font, icon, space, size, stroke, shadow, container } = vars;

/** The glass sheet centered over the screen: a muted icon and a semibold title over a hairline,
 * round buttons on the right with the accent one confirming. */
export const sheet = style({
  position: "fixed",
  inset: 0,
  margin: "auto",
  width: `min(calc(100vw - ${space[6]}), ${container.sm})`,
  maxWidth: "100%",
  maxHeight: "90dvh",
  boxSizing: "border-box",
  overflowY: "auto",
  scrollbarWidth: "none",
  background: `rgb(from ${color.surface} r g b / .72)`,
  WebkitBackdropFilter: "blur(20px) saturate(1.4)",
  backdropFilter: "blur(20px) saturate(1.4)",
  color: color.text,
  border: `${stroke[1]} solid ${tint(color.text, 12)}`,
  borderRadius: radius.xl,
  boxShadow: `${shadow.float}, inset 0 1px 0 ${tint(color.text, 10)}`,
  padding: `${space[2]} ${space[3]} ${space[3]}`,
  selectors: {
    "&::backdrop": { background: backdrop },
    "&::-webkit-scrollbar": { display: "none", width: 0, height: 0 },
  },
});

/** A wider sheet for reading what it asks about. */
export const wide = style({
  width: `min(calc(100vw - ${space[6]}), ${container["2xl"]})`,
});

export const header = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  marginInline: `calc(-1 * ${space[3]})`,
  marginBottom: space[2],
  padding: `${space[0.5]} ${space[3]} ${space[2.5]}`,
  borderBottom: `${stroke[1]} solid ${tint(color.text, 12)}`,
});

export const heading = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[2],
  minWidth: 0,
  marginInlineEnd: "auto",
});

export const headerIcon = style({
  display: "inline-flex",
  alignItems: "center",
  flex: "none",
  color: color.textMuted,
});
globalStyle(`${headerIcon} > svg.lucide`, { width: icon.md, height: icon.md });

export const title = style({
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  color: color.text,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

/** Who asks, when another agent than the tab's own does: a worker seat's label in a pill. */
export const by = style({
  flex: "none",
  fontSize: font.size.xs,
  color: color.text,
  background: tint(color.text, 8),
  borderRadius: radius.full,
  padding: `0 ${space[2]}`,
});

/** A quiet word after the title: a count, a kind. */
export const aside = style({
  flex: "none",
  fontSize: font.size.xs,
  color: color.textMuted,
  fontVariantNumeric: "tabular-nums",
});

/** Round header buttons: the accent one confirms, a quiet one steps back or puts the sheet aside. */
export const confirm = style({});
export const quiet = style({});
const round = `${sheet} ${header} button`;
globalStyle(`${round}.${confirm}, ${round}.${quiet}`, {
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  padding: 0,
  border: 0,
  borderRadius: radius.full,
  cursor: "pointer",
  flex: "none",
  outline: "none",
});
globalStyle(`${round}.${confirm}`, { background: color.accent, color: color.onAccent });
globalStyle(`${round}.${confirm}:enabled:hover`, { background: color.accent, color: color.onAccent, filter: "brightness(1.08)" });
globalStyle(`${round}.${quiet}`, { background: tint(color.text, 6), color: color.textMuted });
globalStyle(`${round}.${quiet}:enabled:hover`, { background: tint(color.text, 10), color: color.text });
globalStyle(`${round}.${confirm}:disabled, ${round}.${quiet}:disabled`, { opacity: 0.4, cursor: "default" });
globalStyle(`${round}.${confirm}:focus-visible, ${round}.${quiet}:focus-visible`, { boxShadow: `0 0 0 ${stroke[2]} ${tint(color.text, 40)}` });
globalStyle(`${round} > svg.lucide`, { width: icon.md, height: icon.md });
globalStyle(`${round}.${confirm} > svg.lucide`, { strokeWidth: 2.5 });

/** A line in a sheet (a label, an optional detail under it): a choice, whose picked one is tinted,
 * or a list row with its own button on the right. */
export const option = style({
  display: "grid",
  gridTemplateColumns: "minmax(0,1fr) auto",
  alignItems: "center",
  columnGap: space[2],
  width: "100%",
  minHeight: size[10],
  boxSizing: "border-box",
  padding: `${space[1.5]} ${space[3]}`,
  border: 0,
  borderRadius: radius.xl,
  background: "transparent",
  color: color.text,
  font: "inherit",
  fontSize: font.size.sm,
  textAlign: "start",
  overflowWrap: "anywhere",
  selectors: {
    "button&": { cursor: "pointer" },
    "&:hover": { background: tint(color.text, 5) },
    "&[aria-checked=true], &[aria-pressed=true]": { background: tint(color.text, 7), fontWeight: font.weight.semibold },
    "&:focus-visible": { outline: "none", boxShadow: `inset 0 0 0 ${stroke[1]} ${tint(color.text, 30)}` },
  },
});
globalStyle(`${option} > small`, {
  gridColumn: 1,
  fontSize: font.size.xs,
  fontWeight: font.weight.normal,
  color: color.textMuted,
});
globalStyle(`${option} > svg.lucide`, {
  gridColumn: 2,
  gridRow: "1 / span 2",
  width: icon.md,
  height: icon.md,
  color: color.accent,
});
