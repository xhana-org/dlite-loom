import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, layout, stroke, shadow, space, size, motion, zIndex, container } = vars;
/** The terminal view's text, set on the output from terminal.fontSize and terminal.lineHeight (Terminal.tsx); never a token. */
export const terminalFontVar = "--terminal-font-size";
export const terminalLineVar = "--terminal-line-height";
/** terminal.lineHeight as a ratio: aligned rows in the chat (tables, boxes) keep the terminal's proportions. */
export const terminalRatioVar = "--terminal-line-ratio";
const terminalFont = `var(${terminalFontVar}, 14px)`;
const terminalLine = `var(${terminalLineVar}, 22px)`;
const border = stroke[1] + " solid " + color.border;
export const session = style({
  position: "relative",
  minWidth: 0,
  height: "100%",
  display: "flex",
  flexDirection: "column",
  padding: `0 clamp(${space[3.5]}, 3vw, ${space[14]})`,
});
export const header = style({
  display: "flex",
  alignItems: "center",
  gap: space[3],
  flexWrap: "wrap",
  paddingBlock: space[3.5],
  "@media": { [responsive.compact]: {
    position: "absolute", insetInline: 0, top: 0, zIndex: zIndex.above,
    border: 0, pointerEvents: "none", padding: 0,
  } },
  color: color.textMuted,
  fontSize: font.size.xs,
});
globalStyle(header + " strong", { color: color.text, fontSize: font.size.sm });
globalStyle(header + " [data-live=yes]", { color: color.accent });
globalStyle(header + " > button", { pointerEvents: "auto" });
export const tabs = style({
  marginLeft: "auto",
  "@media": { [responsive.compact]: {
    position: "absolute", top: space[2], left: "50%", transform: "translateX(-50%)",
    width: "max-content", opacity: 0, visibility: "hidden",
    transition: "opacity 1s ease, visibility 0s 1s",
    selectors: { "&[data-visible=yes]": {
      visibility: "visible", opacity: 1, pointerEvents: "auto",
      transition: `opacity ${motion.duration.fast} ease`,
    } },
  } },
});
export const output = style({
  position: "relative",
  flex: 1,
  minHeight: 0,
  marginTop: space[3],
  overflow: "clip",
});
const slide = { transition: `transform ${motion.duration.slow} ${motion.ease.out}` };
export const chatPage = style({
  ...slide,
  position: "absolute",
  inset: 0,
  // Horizontal drags stay with the page so the drawer can follow the finger.
  "@media": { [responsive.compact]: { touchAction: "pan-y pinch-zoom" } },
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
// Shown while files are dragged over the terminal; never takes the pointer.
export const dropHint = style({
  position: "absolute",
  inset: 0,
  zIndex: zIndex.above,
  display: "grid",
  placeItems: "center",
  pointerEvents: "none",
  borderRadius: radius.xl,
  border: stroke[2] + " dashed " + color.accent,
  color: color.text,
  fontSize: font.size.sm,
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
    fontSize: terminalFont,
    lineHeight: terminalLine,
    fontVariantLigatures: "none",
    cursor: "text",
    "@media": { [responsive.compact]: { touchAction: "pan-y pinch-zoom",
      selectors: { "&[data-original]": { touchAction: "auto" } },
    } },
    ...slide,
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
  height: terminalLine,
  lineHeight: terminalLine,
});
export const measure = style({
  position:"absolute", top:0, left:0, visibility:"hidden", width:"1ch", height:terminalLine,
});
export const fitBox = style({
  display:"block", minWidth:0, maxWidth:"100%",
  selectors:{ "&[data-fit]":{ overflow:"clip" } },
});
export const sheet = style({
  display:"block", position:"relative", width:"max-content", transformOrigin:"top left",
  selectors:{ "&[data-terminal]":{ minWidth:"var(--terminal-width)" } },
});
export const viewTools = style({
  display:"flex", alignItems:"center", justifyContent:"flex-end", gap:space[2], paddingBlock:space[1],
});
export const viewButton = style({
  background:color.surface, border, borderRadius:radius.full, color:color.text,
  fontSize:font.size.xs, padding:`${space[2]} ${space[3]}`, cursor:"pointer",
});
export const run = style({
  color: "var(--run-fg)",
  backgroundColor: "var(--run-bg)",
  fontWeight: font.weight.normal,
  fontStyle: "normal",
  selectors: {
    "&[data-fixed]": { display: "inline-block", width: "var(--run-width)" },
    "&[data-bold]": { fontWeight: font.weight.bold },
    "&[data-italic]": { fontStyle: "italic" },
    "&[data-dim]": { opacity: 0.65 },
    '&[data-decoration="underline"]': { textDecorationLine: "underline" },
    '&[data-decoration="strike"]': { textDecorationLine: "line-through" },
  },
});
const cursorPosition = {
  top: `calc(var(--cursor-row, 0) * ${terminalLine})`,
  left: "calc(var(--cursor-column, 0) * 1ch)",
};
export const cursor = style({
  ...cursorPosition,
  position: "absolute",
  height: `calc(${terminalLine} - 1px)`,
  width: "1ch",
  background: color.accent,
  opacity: 0.65,
  pointerEvents: "none",
});
export const preedit = style({
  ...cursorPosition,
  position: "absolute",
  height: terminalLine,
  lineHeight: terminalLine,
  whiteSpace: "pre",
  zIndex: zIndex.raised,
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
  width: stroke[1],
  height: stroke[1],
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
    minWidth: 0,
    overflowX: "clip",
    padding: `${space[2]} max(${space[1]}, (100% - ${container["4xl"]}) / 2) ${space[8]}`,
    lineHeight: 1.75,
  },
]);
// Agent output reads as plain text on the page, like the agents' own terminals; only the
// user's input keeps a bubble.
globalStyle(feed + " article", {
  position: "relative",
  maxWidth: "100%",
  marginBlock: space[2.5],
});
globalStyle(feed + " article[data-kind=input]", {
  width: "fit-content",
  maxWidth: "94%",
  marginLeft: "auto",
  padding: `${space[3]} ${space[4]} ${space[3]}`,
  borderRadius: `${radius["2xl"]} ${radius.sm} ${radius["2xl"]} ${radius["2xl"]}`,
  background: color.selected,
  border: stroke[1] + " solid color-mix(in srgb, " + color.accent + " 40%, transparent)",
});
export const copy = style({
  position: "absolute",
  top: `calc(-1 * ${space[1]})`,
  right: 0,
  padding: `${space[0.5]} ${space[2]}`,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  color: color.textMuted,
  background: color.bg,
  border,
  borderRadius: radius.md,
  opacity: 0,
  userSelect: "none",
  selectors: { "article:hover > &, &:focus-visible": { opacity: 1 } },
});
globalStyle(feed + " article[data-kind=prompt]", {
  padding: `${space[1.5]} 0`,
  color: color.textMuted,
});
globalStyle(feed + " article[data-kind=gap]", {
  padding: 0,
  height: size[1],
  margin: 0,
  border: 0,
});
globalStyle(feed + " article[data-kind=choice]", {
  padding: `${space[2]} 0`,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  lineHeight: 1.7,
});
globalStyle(feed + " article:is([data-kind=progress],[data-kind=note])", {
  marginBlock: space[1.5],
  fontSize: font.size.xs,
  color: color.textMuted,
});
globalStyle(feed + " article[data-kind=note]", { cursor: "pointer" });
globalStyle(feed + " article[data-kind=progress]", { width: "100%" });
// What a turn read and ran, from the agent's own log, under the note or fold that sums it up.
export const calls = style({
  margin: `${space[1]} 0 ${space[0.5]}`,
  padding: `0 0 0 ${space[3.5]}`,
  listStyle: "none",
  borderLeft: border,
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  lineHeight: 1.55,
  color: color.text,
});
export const call = style({ marginBlock: space[1.5] });
export const callName = style({ fontWeight: font.weight.semibold, color: color.accent });
export const callText = style({
  margin: 0,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
});
globalStyle(calls + " details > summary", {
  cursor: "pointer",
  color: color.textMuted,
  fontSize: font.size.xs,
});
export const continuation = style({ whiteSpace: "normal" });
export const wrappedDetail = style({
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
});
export const content = style({
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  minWidth: 0,
});
export const children = style({
  marginTop: space[1.5],
  paddingLeft: space[3.5],
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  fontVariantLigatures: "none",
});
globalStyle(
  feed +
    " :is([data-kind=surface],[data-kind=fixed],[data-kind=status],[data-kind=prompt]) ." +
    content,
  {
    fontFamily: font.family.mono,
    fontSize: font.size.sm,
    fontVariantLigatures: "none",
  },
);
globalStyle(feed + " details", { overflow: "clip" });
globalStyle(feed + " summary", {
  cursor: "pointer",
  fontWeight: font.weight.medium,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
});
globalStyle(feed + " progress", {
  display: "block",
  width: "100%",
  height: size[1.5],
  accentColor: color.accent,
  marginTop: space[2.5],
});
export const activity = style({
  display: "flex",
  gap: space[3],
  alignItems: "center",
  width: `min(100%, ${container["4xl"]})`,
  margin: "auto",
  fontVariantNumeric: "tabular-nums",
  flexWrap: "wrap",
});
/** Holds the status overlay just above the composer, taking no height of its own. */
export const statusDock = style({
  position: "relative",
  height: 0,
  width: `min(100%, ${container["4xl"]})`,
  marginInline: "auto",
  zIndex: zIndex.raised,
});
/** The session's state, floating at the feed's bottom-right corner. */
export const status = style({
  position: "absolute",
  right: 0,
  bottom: 0,
  display: "flex",
  alignItems: "center",
  gap: space[2],
  maxWidth: "100%",
  padding: `${space[1]} ${space[3]}`,
  borderRadius: radius.full,
  background: `rgb(from ${color.bg} r g b / .82)`,
  border: `${stroke[1]} solid ${color.line}`,
  color: color.textMuted,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
  pointerEvents: "none",
});
globalStyle(`${status} > *`, { flexShrink: 0 });
globalStyle(`${status} > [data-tip]`, { flex: "0 1 auto", maxWidth: "32ch", pointerEvents: "auto" });
globalStyle(`:is(.${activity},.${status}) [role=status]`, { color: color.text });
globalStyle(`:is(.${activity},.${status}) [role=status]::before`, {
  content: '""',
  display: "inline-block",
  width: size[2],
  height: size[2],
  borderRadius: "50%",
  background: color.textMuted,
  marginRight: space[2],
});
globalStyle(`:is(.${activity},.${status}) [data-active=yes]::before`, {
  background: color.accent,
  boxShadow: `0 0 0 ${space[1]} color-mix(in srgb, ${color.accent} 12%, transparent)`,
});
export const keys = style({
  display: "flex",
  flexWrap: "wrap",
  gap: space[1.5],
  width: `min(100%, ${container["4xl"]})`,
  margin: "auto",
});
globalStyle(session + " ." + activity + " button:first-of-type", {
  marginLeft: "auto",
});
globalStyle(session + " :is(." + activity + ",." + keys + ") button", {
  padding: `${space[1]} ${space[2.5]}`,
  fontWeight: font.weight.medium,
  color: color.textMuted,
  background: "transparent",
  borderRadius: radius.full,
});
export const footer = style({
  minHeight: 0,
  overflowY: "auto",
  paddingBlock: space[2.5],
  gap: space[2],
  display: "grid",
  // A column never wider than the footer: an unbroken path in the composer must not widen it.
  gridTemplateColumns: "minmax(0, 1fr)",
  alignItems: "center",
  color: color.textMuted,
  fontSize: font.size.xs,
});

export const compose = style({});
/** The attach button, at the composer's left edge. */
export const attach = style({});
const sendSize = size[12];
/** The composer is one card: previews (when any) and the text above, a row of buttons below. */
const inner = size[10];
globalStyle(footer + " ." + compose + ":not([hidden])", {
  display: "grid",
  gridTemplateColumns: "auto minmax(0, 1fr) auto",
  alignItems: "center",
  gap: `${space[1]} ${space[1]}`,
  width: `min(100%, ${container["4xl"]})`,
  margin: "auto",
  padding: `${space[2]} ${space[2]} calc((${sendSize} - ${inner}) / 2)`,
  background: color.surface,
  border: `${stroke[1]} solid ${color.line}`,
  borderRadius: radius["3xl"],
});
/** The buttons between + and send: the model on the left, terminal keys and stop on the right. */
export const tools = style({
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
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
  padding: `0 ${space[2]}`,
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
globalStyle(`${footer} ${tools} button[aria-label="중단 요청"]`, { marginLeft: "auto" });
globalStyle(`${footer} ${tools} button strong`, { color: color.text, fontWeight: font.weight.semibold });
globalStyle(`${footer} ${tools} button[aria-expanded=true]`, { color: color.accent });
globalStyle(`${footer} ${tools} button:enabled:hover`, {
  "@media": {
    "(hover: hover)": { background: color.line, color: color.text },
    "(hover: none)": { background: "transparent" },
  },
});
globalStyle(`${footer} ${tools} button > svg`, { width: vars.icon.md, height: vars.icon.md });
/** Small previews of attached files, a row of their own above the text; they scroll sideways. */
export const previews = style({
  gridColumn: "1 / -1",
  minWidth: 0,
  display: "flex",
  gap: space[1],
  overflowX: "auto",
  overflowY: "hidden",
  scrollbarWidth: "none",
  margin: 0,
  padding: 0,
  listStyle: "none",
});
const thumb = size[10];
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
  borderRadius: radius.lg,
  border: `${stroke[1]} solid ${color.line}`,
});
export const previewFile = style({
  display: "grid",
  placeItems: "center",
  color: color.accent,
  background: `color-mix(in srgb, ${color.text} 6%, transparent)`,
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
globalStyle(`${session} ${footer} ${compose} textarea`, {
  gridColumn: "1 / -1",
  minWidth: 0,
  minHeight: inner,
  maxHeight: `calc(${inner} + 5lh)`,
  fieldSizing: "content",
  overflowWrap: "anywhere",
  outline: "none",
  resize: "none",
  fontSize: font.size.sm,
  lineHeight: 1.6,
  background: "transparent",
  border: 0,
  paddingInline: space[2],
  paddingBlock: `calc((${inner} - 1lh) / 2)`,
});
globalStyle(`${compose} textarea:placeholder-shown`, {
  height: inner, overflow: "hidden", whiteSpace: "nowrap",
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
  color: color.ink,
});
globalStyle(`${footer} ${compose} > button.${attach}`, {
  background: "transparent",
  color: color.text,
});
// Hover only where there is a pointer: a tap would leave it lit on a phone.
globalStyle(`${footer} ${compose} > button.${attach}:enabled:hover`, {
  "@media": {
    "(hover: hover)": { background: color.line, color: color.text },
    "(hover: none)": { background: "transparent", color: color.text },
  },
});
// The attach menu reads like the settings list: tinted icon chips in one rounded card.
const tint = (base: string, amount: number) => `color-mix(in srgb, ${base} ${amount}%, transparent)`;
export const attachMenu = style({
  position: "fixed",
  inset: "auto",
  margin: 0,
  padding: space[1.5],
  flexDirection: "column",
  gap: space[0.5],
  background: color.surface,
  color: color.text,
  border: `${stroke[1]} solid ${color.line}`,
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
globalStyle(`${footer} ${attachMenu} > button:enabled:hover`, { background: tint(color.text, 5), color: color.text });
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
  background: color.focus,
  color: color.ink,
});
globalStyle(footer + " button", {
  background: color.accent,
  color: color.ink,
  fontWeight: font.weight.semibold,
  borderRadius: radius.full,
  paddingInline: space[3],
});
export const current = style({
  flex: "1 1 0",
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  color: color.accent,
});
globalStyle(output + " [data-link]", {
  cursor: "pointer",
  textUnderlineOffset: "3px",
  textDecorationColor: color.accent,
});
globalStyle(output + " [data-link]:hover", {
  outline: stroke[1] + " solid " + color.accent,
  borderRadius: radius.xs,
});
export const grid = style({
  display: "block",
  minWidth: 0,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  fontVariantLigatures: "none",
});
export const compactTable = style({
  width:"100%", borderCollapse:"collapse", tableLayout:"fixed", whiteSpace:"normal",
  overflowWrap:"anywhere", fontVariantNumeric:"tabular-nums", fontSize:font.size.sm,
});
globalStyle(compactTable+" td",{padding:space[1], textAlign:"center", borderBottom:border});
export const fullGrid = style({
  background:color.bg, color:color.text, border, borderRadius:radius.xl,
  width:"96dvw", maxWidth:"96dvw", maxHeight:"92dvh", padding:space[3],
  selectors:{"&::backdrop":{background:"rgb(from "+color.bg+" r g b / .76)"}},
});
globalStyle(fullGrid+" pre",{
  whiteSpace:"pre", fontFamily:font.family.mono, fontSize:font.size.base,
  maxHeight:"75dvh", overflow:"auto", userSelect:"text", lineHeight:1.5,
});
const alignedLine = `calc(${font.size.sm} * var(${terminalRatioVar}, 1.6))`;
export const aligned = style({
  display: "block",
  height: alignedLine,
  lineHeight: alignedLine,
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
  gap: space[1.5],
  alignItems: "center",
  height: size[4.5],
});
const blink = keyframes({
  "0%, 80%, 100%": { opacity: 0.25, transform: "translateY(0)" },
  "40%": { opacity: 1, transform: "translateY(-2px)" },
});
globalStyle(dots + " i", {
  width: size[1.5],
  height: size[1.5],
  borderRadius: "50%",
  background: color.textMuted,
  animation: `${blink} ${motion.duration.loop} ${motion.ease.inOut} infinite`,
});
globalStyle(dots + " i:nth-child(2)", { animationDelay: ".15s" });
globalStyle(dots + " i:nth-child(3)", { animationDelay: ".3s" });
globalStyle(feed + " article[data-kind=pending]", { padding: `${space[2]} ${space[4]}` });

const ready = `${chatPage}[data-preparing]`;
globalStyle(`${chatPage}[data-centered]`, { overflowY: "auto" });
globalStyle(`${chatPage}[data-centered] ${footer}`, {
  marginBlock: "auto",
  overflow: "visible",
});
globalStyle(`${ready} ${footer}`, {
  width: `min(100%, ${layout.composer})`,
  marginInline: "auto",
  borderTop: "none",
  display: "flex",
  flexDirection: "column",
  alignItems: "stretch",
  gap: space[3],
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
// Ready to start: the composer is a card, the text above and its buttons in a row below.
globalStyle(`${ready} ${footer} ${compose}:not([hidden])`, {
  width: "100%",
  margin: 0,
  padding: space[3],
  display: "grid",
  gridTemplateColumns: "auto minmax(0,1fr) auto",
  alignItems: "end",
  gap: space[2],
  border: `${stroke[1]} solid ${color.line}`,
  boxShadow: shadow.float,
});
globalStyle(`${ready} ${footer} ${compose} textarea`, {
  gridArea: "1 / 1 / 2 / -1",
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
export const choices = style({
  gridColumn: "1 / -1",
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: space[1.5],
  minWidth: 0,
});
export const startupDialog = style({
  background: color.surface,
  color: color.text,
  border,
  borderRadius: radius["3xl"],
  padding: space[2.5],
  width: container["2xl"],
  maxWidth: "94dvw",
  maxHeight: "86dvh",
  overflow: "auto",
  selectors: {
    "&[open]": { display: "grid", gap: space[3], gridTemplateColumns:"minmax(0,1fr)" },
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
  padding: space[3],
  borderRadius: radius.xl,
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
});
globalStyle(startupDialog + " button", {
  borderRadius: radius.full,
  paddingInline: space[3],
  minHeight: size[8],
});
globalStyle(startupDialog + " button:last-child", {
  background: color.accent,
  color: color.ink,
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
  gap: space[1],
  flexWrap: "wrap",
  fontSize: font.size.xs,
  marginBlockEnd: space[3],
});
globalStyle(delivery + " button", {
  background: "transparent",
  color: color.textMuted,
  borderRadius: radius.full,
  paddingInline: space[2],
  minHeight: size[8],
});
globalStyle(delivery + " button:enabled:hover", {
  background: color.selected,
  color: color.text,
});
globalStyle(delivery + " button:first-child:not(:only-child)", {
  color: color.accent,
});

export const frozen = style({ display: "contents" });
