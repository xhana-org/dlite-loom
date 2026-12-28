import { style } from "@vanilla-extract/css";
import logo from "../shared/dlite-loom.png";
import { tint } from "../shared/tokens/color";
import { dialogScrim } from "../shared/tokens/dialog";
import { splashBackground } from "../shared/tokens/startup";
import { vars } from "../shared/tokens/theme.css";

const { color, container, font, radius, shadow, size, space, stroke, zIndex } = vars;

// It looks like the UI's splash (ui/shell/App.css.ts), which follows it.
export const page = style({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.raised,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: space[6],
  padding: space[6],
  background: splashBackground,
  color: color.text,
  fontFamily: font.family.ui,
  fontSize: font.size.sm,
  textAlign: "center",
});

export const mark = style({
  width: "6rem",
  height: "6rem",
  background: tint(color.text, 35),
  mask: `url(${logo}) center / contain no-repeat`,
});

export const text = style({ margin: 0, minHeight: "1.6em", maxWidth: "22rem", wordBreak: "keep-all" });

export const actions = style({ display: "grid", gap: space[3], justifyItems: "center", width: "100%", maxWidth: "20rem" });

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

export const button = style({
  minHeight: size[10],
  padding: `0 ${space[6]}`,
  border: 0,
  borderRadius: radius.full,
  background: color.text,
  color: color.bg,
  font: "inherit",
  cursor: "pointer",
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

const wide = { boxSizing: "border-box", display: "grid", placeItems: "center", width: "100%" } as const;
export const advised = style([button, { ...wide, textDecoration: "none" }]);
export const choice = style([button, { ...wide, background: color.raised, color: color.text }]);
