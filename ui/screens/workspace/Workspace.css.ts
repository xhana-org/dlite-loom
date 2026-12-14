import { responsive } from "../../shared/tokens/responsive";
import { globalStyle, style } from "@vanilla-extract/css";
import {
  accessible,
  panelColors,
  vars,
} from "../../shared/tokens/theme.css";

import { layout, slide } from "./workspaceParts.css";
import { nav } from "./TitleBar.css";
import { divider, horizontalBar } from "./Divider.css";

const { color, space, control, font, radius, contrast } = vars;
export { layout };
export const scroll = style({ overflow: "auto", flex: 1, minWidth: 0 });
/** Sidebar beside the screens. */
export const panes = style({ display: "flex", flex: 1, minHeight: 0, position:"relative" });
export const shade = style({
  position:"absolute", inset:0, zIndex:30, background:"rgb(0 0 0 / .45)",
  "@media": { [responsive.mediumUp]: { display:"none" } },
});
export const noTab = style({
  height: "100%",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: space.sm,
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
    [responsive.mediumUp]: { gridTemplateColumns: "0 32px minmax(0,1fr)" },
  },
});
globalStyle(studio + "[data-collapsed=right]", {
  "@media": {
    [responsive.mediumUp]: { gridTemplateColumns: "minmax(0,1fr) 32px 0" },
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
    border: `1px solid ${color.border}`,
    padding: space.sm,
    borderRadius: radius.sm,
    minWidth: 0,
  },
);
globalStyle(`${layout} button`, {
  background: color.raised,
  cursor: "pointer",
  fontSize: font.size.sm,
  whiteSpace: "nowrap",
});
globalStyle(`${layout} button:hover:enabled`, {
  borderColor: color.accentCalm,
});
globalStyle(`${layout} button:disabled`, { cursor: "default", opacity: 0.4 });
globalStyle(`${layout} button[aria-pressed=true]`, {
  background: color.selected,
  borderColor: color.accentCalm,
  color: color.accentCalm,
});
globalStyle(`${layout} :focus-visible:where(:not([data-dropdown]))`, {
  outline: `2px solid ${color.accentCalm}`,
  outlineOffset: -2,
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
const line = `${control.stroke} solid ${control.line}`;
globalStyle(`${layout} :is(input,textarea)${scope}`, {
  border: line,
  borderRadius: control.radius,
  accentColor: color.accentCalm,
});
globalStyle(`${layout} input[type=checkbox]${scope}`, {
  margin: 0,
  padding: 0,
  width: control.check,
  height: control.check,
  flexShrink: 0,
  cursor: "pointer",
  verticalAlign: "middle",
});
globalStyle(button, {
  border: line,
  borderRadius: radius.pill,
  fontWeight: 500,
  padding: `${space.tight} ${space.inset}`,
  transition: `background-color ${control.duration}, border-color ${control.duration}, color ${control.duration}`,
});
globalStyle(button + " > svg.lucide", {
  width: control.icon,
  height: control.icon,
  verticalAlign: "middle",
  pointerEvents: "none",
  flexShrink: 0,
});
globalStyle(button + ":where(:enabled:hover)", {
  backgroundColor: control.hover,
  borderColor: color.textMuted,
});
globalStyle(button + ":where(:enabled:active)", { borderColor: control.focus });
globalStyle(button + "[aria-pressed=true]", {
  color: control.focus,
  background: control.active,
  borderColor: color.accentCalm,
});
globalStyle(
  `${layout} :is(button,input,textarea,summary,a)${scope}:focus-visible`,
  {
    outline: `${control.ring} solid ${control.focus}`,
    outlineOffset: space.hair,
  },
);
globalStyle(button + "[aria-pressed=true]:focus-visible", {
  outlineOffset: space.hair,
});
globalStyle(`${layout} button[aria-label] > svg.lucide${scope}`, {
  width: control.smallIcon,
  height: control.smallIcon,
});
const controls =
  ":is([data-appearance],button,input,textarea,select,label,small,dialog,nav,header,footer,[role=status],[role=tooltip])";
globalStyle(`${layout}[data-large] ${controls}${scope}`, {
  vars: {
    [font.size.sm]: accessible.type.sm,
    [font.size.md]: accessible.type.md,
    [font.size.lg]: accessible.type.lg,
    [control.icon]: accessible.type.md,
    [control.check]: accessible.type.lg,
  },
});
globalStyle(`${layout}[data-contrast] ${controls}${scope}`, {
  vars: {
    [color.text]: contrast.text,
    [color.textMuted]: contrast.muted,
    [control.line]: contrast.line,
    [control.focus]: contrast.focus,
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
