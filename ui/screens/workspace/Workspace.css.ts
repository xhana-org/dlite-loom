import { responsive } from "../../shared/tokens/responsive";
import { globalStyle, style } from "@vanilla-extract/css";
import { panelColors, vars } from "../../shared/tokens/theme.css";

import { layout, slide } from "./workspaceParts.css";
import { nav } from "./TitleBar.css";
import { divider, horizontalBar } from "./Divider.css";

const { color, font, radius, contrast, stroke, motion, icon, space, zIndex, size } = vars;
export { layout };
export const scroll = style({ overflow: "auto", flex: 1, minWidth: 0 });
/** Sidebar beside the screens. */
export const panes = style({ display: "flex", flex: 1, minHeight: 0, position:"relative" });
export const shade = style({
  position:"absolute", inset:0, zIndex:zIndex.scrim, background:"rgb(0 0 0 / .45)",
  "@media": { [responsive.mediumUp]: { display:"none" } },
});
export const noTab = style({
  height: "100%",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: space[2],
  color: color.textMuted,
});
export const studio = style({
  display: "grid",
  height: "100%",
  gridTemplateColumns: "var(--board, 50%) 0 minmax(0,1fr)",
  background: color.border,
  "@media": {
    [responsive.compact]: {
      height: "auto",
      gridTemplateColumns: "minmax(0,1fr)",
      gridTemplateRows: "auto 60vh",
    },
  },
});
const panel = style({
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  minWidth: 0,
  background: color.bg,
});
export const board = style({
  position: "relative",
  overflow: "hidden",
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  minWidth: 0,
});
export const graph = style([
  panel,
  { flex: 1, "@media": { [responsive.compact]: { flex: "0 0 70vh" } } },
]);
export const editor = style([panel, { overflow: "hidden" }]);
globalStyle(studio + "[data-collapsed=left]", {
  "@media": {
    [responsive.mediumUp]: { gridTemplateColumns: `0 ${size[8]} minmax(0,1fr)` },
  },
});
globalStyle(studio + "[data-collapsed=right]", {
  "@media": {
    [responsive.mediumUp]: { gridTemplateColumns: `minmax(0,1fr) ${size[8]} 0` },
  },
});
globalStyle(
  studio +
    "[data-collapsed=left] " +
    board +
    ", " +
    studio +
    "[data-collapsed=right] " +
    editor,
  {
    "@media": { [responsive.mediumUp]: { visibility: "hidden" } },
  },
);
export const side = style({
  display: "grid",
  gridTemplateRows: "minmax(0,1fr)",
  minHeight: 0,
  minWidth: 0,
  overflow: "hidden",
  flex: "0 0 calc(100% - var(--graph, 55%))",
  background: color.surface,
  transition: "flex-basis " + slide,
  "@media": {
    [responsive.compact]: {
      flex: "0 0 auto",
      gridTemplateRows: "1fr",
      transition: "grid-template-rows " + slide,
    },
  },
});
export const sideScroll = style({
  minHeight: 0,
  minWidth: 0,
  overflow: "auto",
  scrollbarGutter: "stable",
  overscrollBehavior: "contain",
  "@media": {
    [responsive.compact]: {
      overflow: "hidden",
      scrollbarGutter: "auto",
      overscrollBehavior: "auto",
    },
  },
});
globalStyle(board + "[data-collapsed=bottom] " + side, {
  flexBasis: 0,
  "@media": {
    [responsive.compact]: { flexBasis: "auto", gridTemplateRows: "0fr" },
  },
});
for (const pane of [side, horizontalBar]) {
  globalStyle(layout + " " + board + "[data-resizing=true] > " + pane, {
    transition: "none",
  });
  globalStyle(layout + " " + board + " > " + pane, {
    "@media": { [responsive.reducedMotion]: { transition: "none" } },
  });
}
globalStyle(
  `${layout} :is(button,input,select,textarea):where(:not([data-dropdown]))`,
  {
    font: "inherit",
    color: color.text,
    background: color.bg,
    border: `${stroke[1]} solid ${color.border}`,
    padding: space[2],
    borderRadius: radius.sm,
    minWidth: 0,
  },
);
globalStyle(`${layout} button`, {
  background: color.raised,
  cursor: "pointer",
  fontSize: font.size.xs,
  whiteSpace: "nowrap",
});
globalStyle(`${layout} button:hover:enabled`, {
  borderColor: color.accent,
});
globalStyle(`${layout} button:disabled`, { cursor: "default", opacity: 0.4 });
globalStyle(`${layout} button[aria-pressed=true]`, {
  background: color.selected,
  borderColor: color.accent,
  color: color.accent,
});
globalStyle(`${layout} :focus-visible:where(:not([data-dropdown]))`, {
  outline: `${stroke[2]} solid ${color.accent}`,
  outlineOffset: `calc(-1 * ${stroke[2]})`,
});
globalStyle(`${layout} *`, {
  scrollbarColor: `${color.border} transparent`,
  scrollbarWidth: "thin",
});

export const sessionPane = style({
  vars: panelColors,
  background: color.bg,
  color: color.text,
  height: "100%",
});
globalStyle(
  `${nav}, ${side}, ${editor}, [data-appearance], ${layout} dialog, ${layout} [role=tooltip], ${layout} > footer`,
  { vars: panelColors },
);
globalStyle(`${editor}, ${side}, ${nav}`, { color: color.text });
const scope = `:where(:not(${graph}, ${graph} *, [role=menu], [role=menu] *, ${divider}, ${horizontalBar}))`;
const button = `${layout} button${scope}`;
const line = `${stroke[1]} solid ${color.line}`;
globalStyle(`${layout} :is(input,textarea)${scope}`, {
  border: line,
  borderRadius: radius.xl,
  accentColor: color.accent,
});
globalStyle(`${layout} input[type=checkbox]${scope}`, {
  margin: 0,
  padding: 0,
  width: icon.lg,
  height: icon.lg,
  flexShrink: 0,
  cursor: "pointer",
  verticalAlign: "middle",
});
globalStyle(button, {
  border: line,
  borderRadius: radius.full,
  fontWeight: font.weight.medium,
  padding: `${space[1.5]} ${space[2.5]}`,
  transitionProperty: "background-color, border-color, color",
  transitionDuration: motion.duration.fast,
  transitionTimingFunction: motion.ease.standard,
});
globalStyle(button + " > svg.lucide", {
  width: icon.md,
  height: icon.md,
  verticalAlign: "middle",
  pointerEvents: "none",
  flexShrink: 0,
});
globalStyle(button + ":where(:enabled:hover)", {
  backgroundColor: color.hover,
  borderColor: color.textMuted,
});
globalStyle(button + ":where(:enabled:active)", { borderColor: color.focus });
globalStyle(button + "[aria-pressed=true]", {
  color: color.focus,
  background: color.active,
  borderColor: color.selected,
});
globalStyle(
  `${layout} :is(button,input,textarea,summary,a)${scope}:focus-visible`,
  {
    outline: `${stroke[2]} solid ${color.focus}`,
    outlineOffset: space[0.5],
  },
);
globalStyle(button + "[aria-pressed=true]:focus-visible", {
  outlineOffset: space[0.5],
});
globalStyle(`${layout} button[aria-label] > svg.lucide${scope}`, {
  width: icon.sm,
  height: icon.sm,
});
const controls =
  ":is([data-appearance],button,input,textarea,select,label,small,dialog,nav,header,footer,[role=status],[role=tooltip])";
globalStyle(`${layout}[data-contrast] ${controls}${scope}`, {
  vars: {
    [color.text]: contrast.text,
    [color.textMuted]: contrast.muted,
    [color.line]: contrast.line,
    [color.focus]: contrast.focus,
  },
});
const still = {
  transition: "none !important",
  animation: "none !important",
} as const;
for (const suffix of ["", "::before", "::after"]) {
  globalStyle(`${layout}[data-reduce] *${suffix}`, still);
  globalStyle(`${layout} *${suffix}`, {
    "@media": { [responsive.reducedMotion]: still },
  });
}
export const tabPane = style({ height: "100%" });
