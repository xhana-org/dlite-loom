import { style } from "@vanilla-extract/css";
import { dialogScrim } from "../shared/tokens/dialog";
import { vars } from "../shared/tokens/theme.css";

const { color, container, font, radius, shadow, size, space, stroke, zIndex } = vars;

export const page = style({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.banner,
  background: color.bg,
  color: color.text,
  fontFamily: font.family.ui,
  fontSize: font.size.sm,
});

export const actions = style({ display: "grid", gap: space[3], justifyItems: "center", width: "100%" });

export const list = style({ display: "grid", maxWidth: "100%", selectors: { "&[hidden]": { display: "none" } } });
export const row = style({ gap: space[3] });

/** The state is not known. */
export const unknown = style({ selectors: { "&:not([data-state])": { color: color.textMuted, opacity: 0.5 } } });

export const input = style({
  boxSizing: "border-box",
  width: "100%",
  minHeight: size[10],
  padding: `0 ${space[3]}`,
  borderRadius: radius.xl,
  border: `${stroke[1]} solid ${color.border}`,
  background: color.surface,
  color: color.text,
  // Smaller text makes iOS zoom the page in.
  fontSize: font.size.base,
});

/** A question over the page. The page shows how the link is doing behind it. */
export const question = style({
  boxSizing: "border-box",
  width: container.sm,
  padding: space[6],
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius["3xl"],
  background: color.surface,
  boxShadow: shadow.float,
  color: color.text,
  selectors: {
    "&[open]": { display: "grid", gap: space[3] },
    "&::backdrop": dialogScrim,
  },
});

export const words = style({ margin: 0, wordBreak: "keep-all" });

const wide = { boxSizing: "border-box", display: "grid", placeItems: "center", width: "100%" } as const;
const pill = style({
  minHeight: size[10],
  padding: `0 ${space[6]}`,
  border: 0,
  borderRadius: radius.full,
  font: "inherit",
  cursor: "pointer",
});
export const advised = style([pill, { ...wide, background: color.text, color: color.bg, textDecoration: "none" }]);
export const choice = style([pill, { ...wide, background: color.raised, color: color.text }]);
