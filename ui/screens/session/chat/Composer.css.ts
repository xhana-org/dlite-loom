import { globalStyle, style } from "@vanilla-extract/css";
import { mix, tint } from "../../../shared/tokens/color";
import { glassSurface } from "../../../shared/tokens/glass";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, layout, stroke, shadow, space, size, container } = vars;

export const footer = style({
  minHeight: 0,
  overflow: "visible",
  paddingBlock: space[2.5],
  gap: space[2],
  display: "grid",
  // A column never wider than the footer: an unbroken path in the composer must not widen it.
  gridTemplateColumns: "minmax(0, 1fr)",
  alignItems: "center",
  background: "transparent",
  pointerEvents: "none",
  color: color.textMuted,
  fontSize: font.size.xs,
  selectors: {
    "&[data-centered]": {
      marginBlock: "auto",
      overflow: "visible",
      pointerEvents: "auto",
    },
    "&[data-preparing]": {
      width: `min(100%, ${layout.composer})`,
      marginInline: "auto",
      borderTop: "none",
      display: "flex",
      flexDirection: "column",
      alignItems: "stretch",
      gap: space[3],
      pointerEvents: "auto",
    },
  },
});

export const question = style({
  color: color.text,
  fontSize: `calc(${font.size.base} * 1.5)`,
  letterSpacing: "-0.04em",
  fontWeight: font.weight.medium,
  margin: `0 0 ${space[2]}`,
  textAlign: "center",
  textWrap: "balance",
});

export const compose = style({});
/** The attach button, at the composer's left edge. */
export const attach = style({});
/** The composer is one card: previews (when any) and the text above, a row of buttons below. */
const inner = size[10];

globalStyle(footer + " ." + compose + ":not([hidden])", {
  display: "grid",
  gridTemplateColumns: "auto minmax(0, 1fr) auto",
  alignItems: "center",
  gap: space[0.5],
  width: `min(100%, ${container["4xl"]})`,
  margin: "auto",
  // Uniform left, right, and bottom inset around the + and send buttons on every viewport.
  padding: `${space[2]} ${space[1.5]} ${space[1.5]}`,
  ...glassSurface({ alpha: 0.56, blur: vars.glass.blur.lg }),
  borderRadius: radius["3xl"],
  pointerEvents: "auto",
});

/** The buttons between + and send: the model, permission mode, options sheet, then stop. */
export const tools = style({
  display: "flex",
  alignItems: "center",
  gap: 0,
  minWidth: 0,
});

globalStyle(`${footer} ${tools} button`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  flexShrink: 0,
  minWidth: inner,
  height: inner,
  justifyContent: "center",
  padding: `0 ${space[1.5]}`,
  background: "transparent",
  color: color.textMuted,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  borderRadius: radius.full,
});

globalStyle(`${footer} ${tools} button:first-child`, {
  paddingInline: space[3],
  flexShrink: 1,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  justifyContent: "start",
});

globalStyle(`${footer} ${tools} button[data-dropdown]`, {
  paddingInline: space[3],
});

globalStyle(`${footer} ${tools} button[aria-label="세션 옵션"]`, {
  width: inner,
  padding: 0,
});

globalStyle(`${footer} ${tools} button[aria-label="중단"]`, { marginLeft: "auto" });
globalStyle(`${footer} ${tools} button strong`, { color: color.text, fontWeight: font.weight.semibold });
globalStyle(`${footer} ${tools} button[aria-expanded=true]`, { color: color.accent });
globalStyle(`${footer} ${tools} button:enabled:hover`, {
  "@media": {
    "(hover: hover)": { background: color.hover, color: color.text },
    "(hover: none)": { background: "transparent" },
  },
});
globalStyle(`${footer} ${tools} button > svg`, { width: vars.icon.md, height: vars.icon.md });

globalStyle(`${footer} ${tools} select[data-dropdown]`, {
  flexShrink: 0,
  minHeight: inner,
  height: inner,
  padding: `0 ${space[3]}`,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  color: color.textMuted,
});
globalStyle(`${footer} ${tools} select[data-dropdown]:enabled:hover`, {
  "@media": {
    "(hover: hover)": { backgroundColor: color.hover, color: color.text },
    "(hover: none)": { backgroundColor: "transparent" },
  },
});
globalStyle(`${footer} ${tools} select[data-dropdown]:open`, {
  backgroundColor: color.selected,
  color: color.text,
});

/** Small previews of attached files, a row of their own above the text; they scroll sideways. */
const textInset = space[4];
export const previews = style({
  gridColumn: "1 / -1",
  minWidth: 0,
  display: "flex",
  gap: space[1.5],
  overflowX: "auto",
  overflowY: "hidden",
  scrollbarWidth: "none",
  margin: 0,
  padding: `${space[1]} ${textInset} 0`,
  listStyle: "none",
});

const thumb = size[12];
globalStyle(`${previews} > li`, {
  position: "relative",
  flex: "0 0 auto",
  width: thumb,
  height: thumb,
});

globalStyle(`${previews} img, ${previews} > li > span`, {
  width: "100%",
  height: "100%",
  objectFit: "cover",
  borderRadius: radius.sm,
  border: `${stroke[1]} solid ${color.border}`,
});

export const previewFile = style({
  display: "grid",
  placeItems: "center",
  color: color.accent,
  background: tint(color.text, 6),
});

globalStyle(`${footer} ${previews} button`, {
  position: "absolute",
  top: space[0.5],
  right: space[0.5],
  display: "grid",
  placeItems: "center",
  width: size[4.5],
  height: size[4.5],
  padding: 0,
  background: `rgb(from ${color.bg} r g b / .72)`,
  color: color.text,
});

globalStyle(`${footer} ${previews} button:enabled:hover`, { background: color.bg, color: color.text });
globalStyle(`${previews} button > svg`, { width: "70%", height: "70%" });

export const inputWrap = style({
  gridColumn: "1 / -1",
  position: "relative",
  display: "grid",
  minWidth: 0,
});

export const ghost = style({
  minHeight: inner,
  maxHeight: `calc(${inner} + 5lh)`,
  fontFamily: font.family.ui,
  fontSize: font.size.sm,
  lineHeight: 1.6,
  paddingInline: textInset,
  paddingBlock: `calc((${inner} - 1lh) / 2)`,
});

globalStyle(`${footer} ${compose} textarea`, {
  gridArea: "1 / 1",
  width: "100%",
  minWidth: 0,
  minHeight: inner,
  maxHeight: `calc(${inner} + 5lh)`,
  fieldSizing: "content",
  overflowWrap: "anywhere",
  outline: "none",
  resize: "none",
  fontFamily: font.family.ui,
  fontSize: font.size.sm,
  lineHeight: 1.6,
  background: "transparent",
  border: 0,
  paddingInline: textInset,
  paddingBlock: `calc((${inner} - 1lh) / 2)`,
});

globalStyle(`${compose} textarea:placeholder-shown`, {
  height: inner,
  overflow: "hidden",
});

// On the placeholder alone: WebKit multiplies the blank lines of a paste into a textarea that is nowrap.
globalStyle(`${compose} textarea::placeholder`, {
  whiteSpace: "nowrap",
});

globalStyle(`${footer} ${compose} > button`, {
  display: "grid",
  placeItems: "center",
  alignSelf: "end",
  flexShrink: 0,
  width: inner,
  height: inner,
  padding: 0,
  background: color.accent,
  color: color.onAccent,
});

globalStyle(`${footer} ${compose} > button.${attach}`, {
  background: "transparent",
  color: color.text,
});

// Hover only where there is a pointer: a tap would leave it lit on a phone.
globalStyle(`${footer} ${compose} > button.${attach}:enabled:hover`, {
  "@media": {
    "(hover: hover)": { background: color.hover, color: color.text },
    "(hover: none)": { background: "transparent", color: color.text },
  },
});

// The attach menu reads like the settings list: tinted icon chips in one rounded card.
export const attachMenu = style({
  position: "fixed",
  inset: "auto",
  margin: 0,
  padding: space[1.5],
  flexDirection: "column",
  gap: space[0.5],
  background: color.surface,
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.xl,
  boxShadow: shadow.float,
  selectors: { "&:popover-open": { display: "flex" } },
});

globalStyle(`${footer} ${attachMenu} > button`, {
  display: "flex",
  alignItems: "center",
  gap: space[3],
  minHeight: size[12],
  padding: `0 ${space[3]} 0 ${space[1.5]}`,
  background: "transparent",
  border: "none",
  borderRadius: radius.lg,
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  textAlign: "left",
});

globalStyle(`${footer} ${attachMenu} > button:enabled:hover`, {
  background: tint(color.text, 5),
  color: color.text,
});

export const attachIcon = style({
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  flex: "0 0 auto",
  borderRadius: radius.lg,
  background: tint(color.text, 6),
  color: color.accent,
});

globalStyle(`${attachIcon} > svg`, { width: vars.icon.md, height: vars.icon.md });

globalStyle(footer + " button:enabled:hover", {
  background: mix(color.text, 14, color.accent),
  color: color.onAccent,
});

globalStyle(footer + " button", {
  background: color.accent,
  color: color.onAccent,
  fontWeight: font.weight.semibold,
  borderRadius: radius.full,
  paddingInline: space[3],
});

// Ready to start: the composer is a card, the text above and its buttons in a row below.
const ready = `${footer}[data-preparing]`;
globalStyle(`${ready} ${compose}:not([hidden])`, {
  width: "100%",
  margin: 0,
  padding: space[3],
  display: "grid",
  gridTemplateColumns: "auto minmax(0,1fr) auto",
  alignItems: "end",
  gap: space[2],
  border: `${stroke[1]} solid ${color.border}`,
  boxShadow: shadow.float,
});

globalStyle(`${ready} ${compose} ${inputWrap}`, {
  gridArea: "1 / 1 / 2 / -1",
});

globalStyle(`${ready} ${compose} textarea`, {
  minHeight: "2lh",
  width: "100%",
  paddingInline: space[2],
  paddingBlock: space[1],
  fontSize: font.size.base,
  color: color.text,
});

globalStyle(`${ready} ${compose} > button.${attach}`, {
  gridArea: "2 / 1",
});

globalStyle(`${ready} ${compose} > button:not(.${attach})`, {
  gridArea: "2 / 3",
});
