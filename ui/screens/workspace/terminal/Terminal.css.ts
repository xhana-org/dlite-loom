import { motion } from "../../../shared/tokens/motion";
import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, space, control, font, radius } = vars;
const border = "1px solid " + color.border;
export const session = style({
  position: "relative",
  height: "100%",
  display: "flex",
  flexDirection: "column",
  padding: "0 clamp(14px,3vw,54px)",
});
export const header = style({
  display: "flex",
  alignItems: "center",
  gap: 12,
  flexWrap: "wrap",
  paddingBlock: 14,
  borderBottom: border,
  color: color.textMuted,
  fontSize: font.size.sm,
});
globalStyle(header + " strong", { color: color.text, fontSize: font.size.md });
globalStyle(header + " [data-live=yes]", { color: color.accentCalm });
export const tabs = style({ marginLeft: "auto" });
export const output = style({
  position: "relative",
  flex: 1,
  minHeight: 0,
  marginTop: space.md,
  overflow: "clip",
});
const slide = { transition: `transform ${control.slide} ${control.ease}` };
export const chatPage = style({
  ...slide,
  position: "absolute",
  inset: 0,
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  selectors: {
    "&[aria-hidden=true]": {
      transform: "translateX(-102%)",
      pointerEvents: "none",
    },
  },
});
export const terminalHint = style({
  ...slide,
  position: "absolute",
  insetInline: 0,
  bottom: 0,
  minHeight: control.target,
  color: color.textMuted,
  fontSize: font.size.sm,
  paddingBlock: space.tight,
  borderTop: border,
  selectors: { "&[aria-hidden=true]": { transform: "translateX(102%)" } },
});
// Shown while files are dragged over the terminal; never takes the pointer.
export const dropHint = style({
  position: "absolute",
  inset: 0,
  zIndex: 2,
  display: "grid",
  placeItems: "center",
  pointerEvents: "none",
  borderRadius: 12,
  border: "2px dashed " + color.accentCalm,
  color: color.text,
  fontSize: font.size.md,
  background: "color-mix(in srgb, " + color.bg + " 72%, transparent)",
});
const pane = style({
  position: "absolute",
  inset: 0,
  overflow: "auto",
  userSelect: "text",
  scrollbarGutter: "stable",
});
export const surface = style([
  pane,
  {
    fontFamily: font.family.mono,
    fontSize: 14,
    lineHeight: "22px",
    fontVariantLigatures: "none",
    cursor: "text",
    ...slide,
    bottom: control.target,
    selectors: {
      "&[aria-hidden=true]": {
        transform: "translateX(102%)",
        pointerEvents: "none",
      },
    },
  },
]);
export const row = style({
  display: "block",
  whiteSpace: "pre",
  height: 22,
  lineHeight: "22px",
});
export const measure = style({ position: "absolute", visibility: "hidden" });
export const run = style({
  color: "var(--run-fg)",
  backgroundColor: "var(--run-bg)",
  fontWeight: "normal",
  fontStyle: "normal",
  selectors: {
    "&[data-fixed]": { display: "inline-block", width: "var(--run-width)" },
    "&[data-bold]": { fontWeight: "bold" },
    "&[data-italic]": { fontStyle: "italic" },
    "&[data-dim]": { opacity: 0.65 },
    '&[data-decoration="underline"]': { textDecorationLine: "underline" },
    '&[data-decoration="strike"]': { textDecorationLine: "line-through" },
  },
});
const cursorPosition = {
  top: "calc(var(--cursor-row, 0) * 22px)",
  left: "calc(var(--cursor-column, 0) * 1ch)",
};
export const cursor = style({
  ...cursorPosition,
  position: "absolute",
  height: 21,
  width: "1ch",
  background: color.accentCalm,
  opacity: 0.65,
  pointerEvents: "none",
});
export const preedit = style({
  ...cursorPosition,
  position: "absolute",
  height: 22,
  lineHeight: "22px",
  whiteSpace: "pre",
  zIndex: 1,
  pointerEvents: "none",
  color: color.text,
  background: color.bg,
  textDecoration: "underline",
  textUnderlineOffset: "4px",
});
export const keyboard = style({});
globalStyle(session + " textarea." + keyboard, {
  position: "absolute",
  ...cursorPosition,
  width: 1,
  height: 1,
  padding: 0,
  border: 0,
  opacity: 0,
  resize: "none",
});
export const feed = style([
  pane,
  {
    position: "relative",
    flex: 1,
    minHeight: 0,
    overflowAnchor: "none",
    padding: "8px max(4px, (100% - 880px) / 2) 32px",
    lineHeight: 1.75,
  },
]);
// Agent output reads as plain text on the page, like the agents' own terminals; only the
// user's input keeps a bubble.
globalStyle(feed + " article", {
  position: "relative",
  maxWidth: "100%",
  marginBlock: 10,
});
globalStyle(feed + " article[data-kind=input]", {
  width: "fit-content",
  maxWidth: "94%",
  marginLeft: "auto",
  padding: "11px 17px 13px",
  borderRadius: "18px 5px 18px 18px",
  background: color.selected,
  border: "1px solid color-mix(in srgb, " + color.accentCalm + " 40%, transparent)",
});
export const copy = style({
  position: "absolute",
  top: -4,
  right: 0,
  padding: "2px 8px",
  fontSize: 12,
  fontWeight: 500,
  color: color.textMuted,
  background: color.bg,
  border,
  borderRadius: 6,
  opacity: 0,
  userSelect: "none",
  selectors: { "article:hover > &, &:focus-visible": { opacity: 1 } },
});
globalStyle(feed + " article[data-kind=prompt]", {
  padding: "6px 0",
  color: color.textMuted,
});
globalStyle(feed + " article[data-kind=gap]", {
  padding: 0,
  height: 3,
  margin: 0,
  border: 0,
});
globalStyle(feed + " article[data-kind=choice]", {
  padding: "8px 0",
  fontFamily: font.family.mono,
  fontSize: 14,
  lineHeight: 1.7,
});
globalStyle(feed + " article:is([data-kind=progress],[data-kind=note])", {
  marginBlock: 6,
  fontSize: font.size.sm,
  color: color.textMuted,
});
globalStyle(feed + " article[data-kind=note]", { cursor: "pointer" });
globalStyle(feed + " article[data-kind=progress]", { width: "100%" });
// What a turn read and ran, from the agent's own log, under the note or fold that sums it up.
export const calls = style({
  margin: "4px 0 2px",
  padding: "0 0 0 14px",
  listStyle: "none",
  borderLeft: border,
  fontFamily: font.family.mono,
  fontSize: 13,
  lineHeight: 1.55,
  color: color.text,
});
export const call = style({ marginBlock: 6 });
export const callName = style({ fontWeight: 650, color: color.accentCalm });
export const callText = style({
  margin: 0,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
});
globalStyle(calls + " details > summary", {
  cursor: "pointer",
  color: color.textMuted,
  fontSize: 12,
});
export const content = style({
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  overflowX: "auto",
});
export const children = style({
  marginTop: 6,
  paddingLeft: 14,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  fontFamily: font.family.mono,
  fontSize: 14,
  fontVariantLigatures: "none",
});
globalStyle(
  feed +
    " :is([data-kind=surface],[data-kind=fixed],[data-kind=status],[data-kind=prompt]) ." +
    content,
  {
    fontFamily: font.family.mono,
    fontSize: 14,
    fontVariantLigatures: "none",
  },
);
globalStyle(feed + " [data-kind=fixed] ." + content, { overflowX: "hidden" });
globalStyle(feed + " details", { overflow: "clip" });
globalStyle(feed + " summary", {
  cursor: "pointer",
  fontWeight: 500,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
});
globalStyle(feed + " progress", {
  display: "block",
  width: "100%",
  height: 6,
  accentColor: color.accentCalm,
  marginTop: 10,
});
export const activity = style({
  display: "flex",
  gap: 12,
  alignItems: "center",
  width: "min(100%,880px)",
  margin: "auto",
  fontVariantNumeric: "tabular-nums",
  flexWrap: "wrap",
});
globalStyle(activity + " [role=status]", { color: color.text });
globalStyle(activity + " [role=status]::before", {
  content: '""',
  display: "inline-block",
  width: 7,
  height: 7,
  borderRadius: "50%",
  background: color.textMuted,
  marginRight: 8,
});
globalStyle(activity + " [data-active=yes]::before", {
  background: color.accentCalm,
  boxShadow: `0 0 0 ${space.xs} color-mix(in srgb, ${color.accentCalm} 12%, transparent)`,
});
export const keys = style({
  display: "flex",
  flexWrap: "wrap",
  gap: 5,
  width: "min(100%,880px)",
  margin: "auto",
});
globalStyle(session + " ." + activity + " button:first-of-type", {
  marginLeft: "auto",
});
globalStyle(session + " :is(." + activity + ",." + keys + ") button", {
  padding: `${space.xs} ${space.inset}`,
  fontWeight: 500,
  color: color.textMuted,
  background: "transparent",
  borderRadius: radius.pill,
});
export const footer = style({
  minHeight: 0,
  overflowY: "auto",
  paddingBlock: space.inset,
  gap: space.sm,
  display: "grid",
  alignItems: "center",
  borderTop: border,
  color: color.textMuted,
  fontSize: font.size.sm,
});
export const modelDialog = style({
  background: color.surface, color: color.text, border, borderRadius: radius.panel,
  padding: space.inset, width: "min(32rem,92vw)", maxHeight: "85dvh", overflow: "auto",
  selectors: {
    "&[open]": { display: "grid", gap: space.md, gridTemplateColumns: "minmax(0,1fr)" },
    "&::backdrop": { background: `rgb(from ${color.bg} r g b / .76)` },
  },
});
globalStyle(modelDialog+" header", { display:"flex", justifyContent:"space-between", alignItems:"center" });
globalStyle(modelDialog+" fieldset", {
  display:"flex", flexWrap:"wrap", gap:space.sm, minWidth:0, width:"100%",
  maxHeight:"34dvh", overflowY:"auto", padding:0, margin:0, border:0,
});
globalStyle(modelDialog+" legend", { fontWeight:600, marginBottom:space.sm });
globalStyle(footer+" "+modelDialog+" button", {
  background:color.bg, color:color.text, border, borderRadius:control.radius,
  padding:space.sm, minHeight:40, maxWidth:"100%", whiteSpace:"normal", overflowWrap:"anywhere",
});
globalStyle(footer+" "+modelDialog+" button[aria-pressed=true]", {
  borderColor:color.accentCalm, color:color.accentCalm,
  background:`color-mix(in srgb, ${color.accentCalm} 12%, transparent)`,
});
export const compose = style({});
globalStyle(footer + " ." + compose + ":not([hidden])", {
  display: "flex",
  gap: 10,
  width: "min(100%,880px)",
  margin: "auto",
});
globalStyle(footer + " textarea", {
  flex: 1,
  resize: "none",
  fontSize: font.size.md,
  lineHeight: 1.6,
  background: color.surface,
  borderRadius: radius.panel,
  padding: space.md,
});
globalStyle(footer + " " + compose + " button", {
  alignSelf: "center",
  minHeight: control.target,
  background: color.accentCalm,
  color: control.ink,
});
globalStyle(footer + " button:enabled:hover", {
  background: control.focus,
  color: control.ink,
});
globalStyle(footer + " button", {
  background: color.accentCalm,
  color: control.ink,
  fontWeight: 650,
  borderRadius: radius.pill,
  paddingInline: space.md,
});
export const current = style({
  flex: "1 1 0",
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  color: color.accentCalm,
});
globalStyle(output + " [data-link]", {
  cursor: "pointer",
  textUnderlineOffset: "3px",
  textDecorationColor: color.accentCalm,
});
globalStyle(output + " [data-link]:hover", {
  outline: "1px solid " + color.accentCalm,
  borderRadius: 2,
});
export const grid = style({
  display: "block",
  overflowX: "auto",
  overflowY: "hidden",
  fontFamily: font.family.mono,
  fontSize: 14,
  fontVariantLigatures: "none",
});
export const aligned = style({
  display: "block",
  whiteSpace: "pre",
  width: "max-content",
});
export const wide = style({
  display: "inline-block",
  width: "2ch",
  textAlign: "center",
  overflow: "visible",
});
export const narrow = style({
  display: "inline-block",
  width: "1ch",
  textAlign: "center",
  overflow: "visible",
});
export const dots = style({
  display: "inline-flex",
  gap: 5,
  alignItems: "center",
  height: 18,
});
const blink = keyframes({
  "0%, 80%, 100%": { opacity: 0.25, transform: "translateY(0)" },
  "40%": { opacity: 1, transform: "translateY(-2px)" },
});
globalStyle(dots + " i", {
  width: 6,
  height: 6,
  borderRadius: "50%",
  background: color.textMuted,
  animation: `${blink} ${motion.pulse} infinite`,
});
globalStyle(dots + " i:nth-child(2)", { animationDelay: ".15s" });
globalStyle(dots + " i:nth-child(3)", { animationDelay: ".3s" });
globalStyle(feed + " article[data-kind=pending]", { padding: "9px 16px" });
// What the agent draws below its editor, pinned above the composer as it is.
export const agentInfo = style({
  width: "min(100%,880px)",
  margin: "auto",
  fontFamily: font.family.mono,
  fontSize: 12,
  lineHeight: 1.6,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
});

const ready = `${chatPage}[data-preparing]`;
globalStyle(`${chatPage}[data-centered]`, { overflowY: "auto" });
globalStyle(`${chatPage}[data-centered] ${footer}`, {
  marginBlock: "auto",
  overflow: "visible",
});
globalStyle(`${ready} ${footer}`, {
  width: `min(100%, ${control.composer})`,
  marginInline: "auto",
  borderTop: "none",
  display: "flex",
  flexDirection: "column",
  alignItems: "stretch",
  gap: space.md,
});
export const question = style({
  color: color.text,
  fontSize: `calc(${font.size.lg} * 1.5)`,
  letterSpacing: "-0.04em",
  fontWeight: 550,
  margin: `0 0 ${space.sm}`,
  textAlign: "center",
  textWrap: "balance",
});
globalStyle(`${ready} ${footer} ${compose}:not([hidden])`, {
  width: "100%",
  margin: 0,
  padding: space.md,
  display: "grid",
  gridTemplateColumns: "minmax(0,1fr) auto",
  alignItems: "end",
  gap: space.sm,
  background: color.surface,
  borderRadius: radius.panel,
  border: `${control.stroke} solid ${control.line}`,
  boxShadow: control.shadow,
});
globalStyle(`${ready} ${compose}:has(textarea:focus):not([hidden])`, {
  borderColor: color.accentCalm,
});
globalStyle(`${ready} ${compose} textarea`, {
  gridColumn: "1 / -1",
  width: "100%",
  padding: space.sm,
  background: "transparent",
  border: 0,
  fontSize: font.size.lg,
  color: color.text,
  outline: "none",
});
globalStyle(`${ready} ${compose} button[aria-label]`, {
  display: "grid",
  placeItems: "center",
  width: control.terminalRow,
  height: control.terminalRow,
  padding: 0,
  alignSelf: "end",
});
export const choices = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: space.tight,
  minWidth: 0,
});
export const guidance = style({
  textAlign: "center",
  fontSize: font.size.sm,
  color: color.textMuted,
});
export const startupDialog = style({
  background: color.surface,
  color: color.text,
  border,
  borderRadius: radius.panel,
  padding: space.inset,
  width: "min(42rem,94vw)",
  maxHeight: "86dvh",
  overflow: "auto",
  selectors: {
    "&[open]": { display: "grid", gap: space.md },
    "&::backdrop": { background: `rgb(from ${color.bg} r g b / .76)` },
  },
});
export const menuText = style({
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  userSelect: "text",
  minWidth: 0,
  overflow: "auto",
  maxHeight: "54dvh",
  background: color.bg,
  padding: space.md,
  borderRadius: control.radius,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
});
globalStyle(startupDialog + " button", {
  borderRadius: radius.pill,
  paddingInline: space.md,
  minHeight: control.target,
});
globalStyle(startupDialog + " button:last-child", {
  background: color.accentCalm,
  color: control.ink,
  marginInlineStart: "auto",
});
export const outgoing = style({
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
});
export const delivery = style({
  display: "flex",
  justifyContent: "flex-end",
  alignItems: "center",
  gap: space.xs,
  flexWrap: "wrap",
  fontSize: font.size.sm,
  marginBlockEnd: space.md,
});
globalStyle(delivery + " button", {
  background: "transparent",
  color: color.textMuted,
  borderRadius: radius.pill,
  paddingInline: space.sm,
  minHeight: control.target,
});
globalStyle(delivery + " button:enabled:hover", {
  background: color.selected,
  color: color.text,
});
globalStyle(delivery + " button:first-child:not(:only-child)", {
  color: color.accentCalm,
});

export const frozen = style({ display: "contents" });
