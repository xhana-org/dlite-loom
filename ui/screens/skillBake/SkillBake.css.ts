import { createGlobalVar, globalStyle, style } from "@vanilla-extract/css";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";
import { horizontalBar } from "./Divider.css";
import { slide } from "./workspaceParts.css";

const { color, size } = vars;

export const scroll = style({ overflow: "auto", flex: 1, minWidth: 0 });

export const screen = style({
  display: "flex",
  flexDirection: "column",
  height: "100%",
  minHeight: 0,
  "@media": {
    [responsive.compact]: {
      height: "auto",
      minHeight: "100%",
    },
  },
});

/** The divider's shares, written on the box that reads each one; registered as not inherited, so a drag restyles that box only. */
const boardShare = createGlobalVar("board", { syntax: "<percentage>", inherits: false, initialValue: "50%" });
const graphShare = createGlobalVar("graph", { syntax: "<percentage>", inherits: false, initialValue: "55%" });

export const studio = style({
  display: "grid",
  flex: 1,
  minHeight: 0,
  gridTemplateColumns: `${boardShare} 0 minmax(0,1fr)`,
  background: color.border,
  "@media": {
    [responsive.compact]: {
      flex: "0 0 auto",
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
  flex: `0 0 calc(100% - ${graphShare})`,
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
  scrollbarWidth: "thin",
  scrollbarColor: `rgb(from ${color.text} r g b / 0.1) transparent`,
  "@media": {
    [responsive.compact]: {
      overflow: "hidden",
      scrollbarGutter: "auto",
      overscrollBehavior: "auto",
    },
  },
});
globalStyle(`${sideScroll}:hover`, {
  scrollbarColor: `rgb(from ${color.text} r g b / 0.24) transparent`,
});
globalStyle(`${sideScroll}::-webkit-scrollbar`, {
  width: size[1.5],
  height: size[1.5],
  background: "transparent",
});
globalStyle(`${sideScroll}::-webkit-scrollbar-track`, {
  background: "transparent",
});
globalStyle(`${sideScroll}::-webkit-scrollbar-thumb`, {
  background: `rgb(from ${color.text} r g b / 0.1)`,
  borderRadius: vars.radius.full,
});
globalStyle(`${sideScroll}:hover::-webkit-scrollbar-thumb`, {
  background: `rgb(from ${color.text} r g b / 0.22)`,
});
globalStyle(`${sideScroll}::-webkit-scrollbar-thumb:hover`, {
  background: `rgb(from ${color.text} r g b / 0.34)`,
});

globalStyle(board + "[data-collapsed=bottom] " + side, {
  flexBasis: 0,
  "@media": {
    [responsive.compact]: { flexBasis: "auto", gridTemplateRows: "0fr" },
  },
});

for (const pane of [side, horizontalBar]) {
  globalStyle(screen + " " + board + "[data-resizing=true] > " + pane, {
    transition: "none",
  });
  globalStyle(screen + " " + board + " > " + pane, {
    "@media": { [responsive.reducedMotion]: { transition: "none" } },
  });
}

globalStyle(`${side}, ${editor}`, { color: color.text });
