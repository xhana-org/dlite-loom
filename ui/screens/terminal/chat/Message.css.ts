import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { vars } from "../../../shared/tokens/theme.css";
import { terminalRatioVar } from "../Terminal.css";

const { color, font, radius, stroke, space, size } = vars;
const border = stroke[1] + " solid " + color.border;

// Agent output reads as plain text on the page, like the agents' own terminals; only the
// user's input keeps a bubble.
export const message = style({
  position: "relative",
  maxWidth: "100%",
  marginBlock: space[2.5],
  selectors: {
    "&[data-kind=input]": {
      width: "fit-content",
      maxWidth: "94%",
      marginLeft: "auto",
      padding: `${space[3]} ${space[4]} ${space[3]}`,
      borderRadius: `${radius["2xl"]} ${radius.sm} ${radius["2xl"]} ${radius["2xl"]}`,
      background: color.selected,
      border: `${stroke[1]} solid ${tint(color.accent, 40)}`,
    },
    "&[data-kind=prompt]": {
      padding: `${space[1.5]} 0`,
      color: color.textMuted,
    },
    "&[data-kind=gap]": {
      padding: 0,
      height: size[1],
      margin: 0,
      border: 0,
    },
    "&[data-kind=choice]": {
      padding: `${space[2]} 0`,
      fontFamily: font.family.mono,
      fontSize: font.size.sm,
      lineHeight: 1.7,
    },
    "&[data-kind=progress], &[data-kind=note]": {
      marginBlock: space[1.5],
      fontSize: font.size.xs,
      color: color.textMuted,
    },
    "&[data-kind=note]": {
      cursor: "pointer",
    },
    "&[data-kind=progress]": {
      width: "100%",
    },
    "&[data-kind=pending]": {
      padding: `${space[2]} ${space[4]}`,
    },
  },
});

globalStyle(message + " details", { overflow: "clip" });
globalStyle(message + " summary", {
  cursor: "pointer",
  fontWeight: font.weight.medium,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
});
globalStyle(message + " progress", {
  display: "block",
  width: "100%",
  height: size[1.5],
  accentColor: color.accent,
  marginTop: space[2.5],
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
  message +
    ":is([data-kind=surface],[data-kind=fixed],[data-kind=status],[data-kind=prompt]) ." +
    content,
  {
    fontFamily: font.family.mono,
    fontSize: font.size.sm,
    fontVariantLigatures: "none",
  },
);

export const grid = style({
  display: "block",
  minWidth: 0,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  fontVariantLigatures: "none",
});

export const compactTable = style({
  width: "100%",
  borderCollapse: "collapse",
  tableLayout: "fixed",
  whiteSpace: "normal",
  overflowWrap: "anywhere",
  fontVariantNumeric: "tabular-nums",
  fontSize: font.size.sm,
});

globalStyle(compactTable + " td", {
  padding: space[1],
  textAlign: "center",
  borderBottom: border,
});

const alignedLine = `calc(${font.size.sm} * var(${terminalRatioVar}, 1.6))`;
export const aligned = style({
  display: "block",
  height: alignedLine,
  lineHeight: alignedLine,
  whiteSpace: "pre",
  width: "max-content",
});
