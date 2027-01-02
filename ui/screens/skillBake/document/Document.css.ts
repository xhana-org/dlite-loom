export { bar, grow } from "../workspaceParts.css";
import { paper } from "./paper.css";
export { paper };
import { responsive } from "../../../shared/tokens/responsive";
import { style, globalStyle } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";
import { mix, tint } from "../../../shared/tokens/color";

const { color, font, icon: iconSize, palette, radius, shadow, size, space, motion, stroke, zIndex } = vars;

export const docBar = style({
  minHeight: `calc(${size[9]} + ${space[2]} * 2 + ${stroke[1]})`,
  padding: `${space[2]} ${space[4]}`,
  gap: space[2.5],
});

export const readPath = style({
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  color: tint(color.text, 84),
});

export const barControls = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  flex: "0 0 auto",
});

export const barAction = style({
  selectors: {
    [`${docBar} button&`]: {
      display: "inline-flex",
      alignItems: "center",
      gap: space[1],
      minHeight: size[6.5],
      padding: `${space[0.5]} ${space[2.5]}`,
      border: `${stroke[1]} solid ${tint(color.accent, 30)}`,
      borderRadius: radius.xs,
      background: tint(color.accent, 12),
      color: color.accent,
      fontSize: font.size.xs,
      fontWeight: font.weight.semibold,
      whiteSpace: "nowrap",
      transition: `background ${motion.duration.fast} ${motion.ease.standard}`,
    },
    [`${docBar} button&:hover:enabled`]: {
      background: tint(color.accent, 20),
    },
  },
});
globalStyle(`${docBar} button.${barAction} > svg.lucide`, { width: iconSize.sm, height: iconSize.sm });

export const statusBadge = style({
  display: "inline-flex",
  alignItems: "center",
  minHeight: size[5.5],
  paddingInline: space[2],
  borderRadius: radius.xs,
  background: tint(color.text, 6),
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  whiteSpace: "nowrap",
});

export const bodyWrap = style({
  position: "relative",
  flex: 1,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
});

export const addBlockFab = style({
  position: "absolute",
  right: space[4],
  bottom: space[4],
  zIndex: zIndex.raised,
  selectors: {
    "button&&": {
      display: "grid",
      placeItems: "center",
      width: size[8],
      height: size[8],
      padding: 0,
      margin: 0,
      borderRadius: radius.sm,
      background: color.accent,
      border: "none",
      boxShadow: shadow.float,
      color: color.onAccent,
      cursor: "pointer",
      transition: `background ${motion.duration.fast} ${motion.ease.standard}, transform ${motion.duration.fast} ${motion.ease.standard}`,
    },
    "button&&:hover": {
      background: mix(color.text, 14, color.accent),
    },
    "button&&:active": {
      transform: "scale(0.94)",
    },
  },
});
globalStyle(`button.${addBlockFab} > svg`, { width: iconSize.md, height: iconSize.md });

export const toggle = style({
  position: "relative",
  isolation: "isolate",
  display: "grid",
  gridTemplateColumns: "repeat(2,1fr)",
  padding: stroke[2],
  borderRadius: radius.xs,
  background: tint(color.text, 4),
  border: `${stroke[1]} solid ${tint(color.border, 55)}`,
  "::before": {
    content: '""',
    position: "absolute",
    zIndex: zIndex.under,
    insetBlock: stroke[2],
    left: stroke[2],
    width: `calc(50% - ${stroke[2]})`,
    borderRadius: radius.xs,
    background: tint(color.text, 13),
    transition: `transform ${motion.duration.fast} ${motion.ease.out}`,
  },
  selectors: { "&[data-second=true]::before": { transform: "translateX(100%)" } },
});
globalStyle(`${toggle} button[aria-pressed]`, {
  background: "transparent",
  border: 0,
  borderRadius: radius.xs,
  color: neutral.muted,
  minHeight: size[6.5],
  padding: `${space[0.5]} ${space[2.5]}`,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  whiteSpace: "nowrap",
  transition: `color ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`${toggle}[data-second] button[aria-pressed=true]`, {
  color: color.text,
  fontWeight: font.weight.semibold,
  background: "transparent",
});
globalStyle(`${toggle} button[aria-pressed]:hover`, { color: color.text });
globalStyle(`${toggle}::before`, { "@media": { [responsive.reducedMotion]: { transition: "none" } } });

/** Block column. Left gutter fits the six-dot drag handle; right side stays flush with the paper edge. */
export const stack = style({
  margin: 0,
  padding: 0,
  border: 0,
  minWidth: 0,
  display: "grid",
  gap: space[3],
  paddingLeft: space[5],
  paddingRight: 0,
  whiteSpace: "normal",
  lineHeight: 1.6,
  "@media": {
    [responsive.compact]: {
      paddingLeft: space[5],
      paddingRight: 0,
    },
  },
});

/**
 * The workspace styles every button and field globally (`.layout button`, one class plus one element).
 * Document controls restate their look under `paper` (two classes) so theirs wins.
 */
const inPaper = (rules: Record<string, unknown>, state = "") => ({ [`${paper} &${state}`]: rules });

/** 원문이 영문을 앞질러 원문으로 주입되는 칸: 위험색을 옅게 깐 상자. */
const stale = { background: tint(color.danger, 8), boxShadow: `inset 0 0 0 ${stroke[1]} ${tint(color.danger, 45)}`, borderRadius: radius.md };

/** A Notion-style block: borderless, revealing its handle and tools only on hover or focus. */

export const block = style({
  position: "relative",
  display: "grid",
  gap: space[1],
  paddingBlock: space[1],
  color: neutral.text,
  transition: `opacity ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    /** 끌리는 모양은 drag.css 한 벌이고, 여기는 떠오른 블록의 바탕만. */
    "&[data-dragging]": { background: color.selected, borderRadius: radius.md },
    "&[data-stale]": stale,
  },
});

export const pageInfo = style({
  display: "flex",
  flexDirection: "column",
  gap: space[3],
  paddingBottom: space[3.5],
  marginBottom: space[2],
  borderBottom: `${stroke[1]} solid ${tint(color.border, 45)}`,
});

export const metaField = style({
  display: "flex",
  flexDirection: "column",
  gap: space[1],
  minWidth: 0,
});

export const metaLabel = style({
  display: "flex",
  alignItems: "baseline",
  flexWrap: "wrap",
  columnGap: space[2],
  rowGap: space[0.5],
  paddingInline: space[2],
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  color: color.accent,
  userSelect: "none",
});

export const metaHint = style({
  fontWeight: font.weight.normal,
  color: color.textMuted,
  opacity: 0.8,
});
globalStyle(`${metaHint} code`, {
  fontFamily: font.family.mono,
  fontSize: "0.92em",
  padding: `0 ${space[1]}`,
  borderRadius: radius.xs,
  background: tint(color.text, 7),
  color: tint(color.text, 84),
});

const handleBox = {
  display: "grid",
  placeItems: "center",
  width: space[6],
  height: space[6],
  padding: 0,
  margin: 0,
  border: 0,
  borderRadius: radius.sm,
  background: "transparent",
  color: neutral.muted,
  lineHeight: 0,
};

/** The six-dot drag handle in the left gutter. */
export const handle = style({
  position: "absolute",
  top: space[1],
  left: `calc(-1 * (${space[6]} + ${space[1]}))`,
  cursor: "grab",
  opacity: 0,
  transition: `opacity ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    ...inPaper(handleBox),
    ...inPaper({ color: neutral.text, background: color.hover }, ":hover"),
    [`${block}:hover &, &:focus-visible`]: { opacity: 1 },
    "&:active": { cursor: "grabbing" },
  },
  "@media": { [responsive.touch]: { opacity: 1 } },
});
/** `[aria-label]` outranks the workspace's small-icon rule for labelled buttons; the dots match the section icons. */
globalStyle(`${paper} ${handle}[aria-label] > svg.lucide`, { width: vars.icon.md, height: vars.icon.md, display: "block" });

export const blockHead = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minHeight: space[6],
  minWidth: 0,
});

/** The page title row: the muted note sits on the title's baseline. */
export const titleRow = style({
  display: "flex",
  alignItems: "baseline",
  gap: space[2],
  minWidth: 0,
});

/** The section's glyph, left of its heading. */
export const icon = style({
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  color: neutral.muted,
});
globalStyle(`${icon} > svg.lucide`, { width: vars.icon.md, height: vars.icon.md, display: "block" });

/** A block's heading: fixed by the app, not edited here. */
export const heading = style({
  fontSize: "1.1em",
  fontWeight: font.weight.semibold,
  whiteSpace: "nowrap",
});

/** The muted note beside a block's first line. */
export const hint = style({
  color: neutral.muted,
  fontSize: font.size.xs,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  minWidth: 0,
  userSelect: "none",
});

/** An editable field: transparent at rest, revealing a soft fill on focus. */
const fill = {
  minWidth: 0,
  color: neutral.text,
  background: "transparent",
  border: 0,
  outline: "none",
  borderRadius: radius.md,
  padding: `${space[1]} ${space[2]}`,
  fontFamily: "inherit",
  fontSize: "inherit",
  lineHeight: "inherit",
  transition: `background ${motion.duration.fast} ${motion.ease.standard}`,
};
const field = (rules: Record<string, unknown>) => style({
  selectors: {
    ...inPaper({ ...fill, ...rules }),
    ...inPaper({ background: color.hover }, ":focus"),
    ...inPaper({ color: neutral.muted, opacity: 0.6 }, "::placeholder"),
  },
});

export const titleInput = field({
  fieldSizing: "content",
  minWidth: "6ch",
  maxWidth: "100%",
  fontSize: "1.75em",
  fontWeight: font.weight.bold,
  lineHeight: 1.25,
  padding: `${space[0.5]} ${space[2]}`,
});

export const titleText = style({
  display: "block",
  minWidth: 0,
  fontSize: "1.75em",
  fontWeight: font.weight.bold,
  lineHeight: 1.25,
  padding: `${space[0.5]} ${space[2]}`,
  color: neutral.text,
  overflowWrap: "anywhere",
});

export const summaryBox = style({
  width: "100%",
  color: neutral.text,
  background: tint(color.text, 3),
  borderLeft: `${stroke[2]} solid ${tint(color.border, 85)}`,
  borderRadius: `0 ${radius.xs} ${radius.xs} 0`,
  padding: `${space[1.5]} ${space[2.5]}`,
  fontSize: font.size.sm,
  lineHeight: 1.5,
  margin: 0,
});

export const commandGrid = style({
  display: "grid",
  gap: space[1.5],
  margin: 0,
  padding: 0,
  listStyle: "none",
});

export const commandItem = style({
  selectors: {
    [`${paper} button&`]: {
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: space[2],
      width: "100%",
      padding: `${space[2]} ${space[2.5]}`,
      borderRadius: radius.sm,
      border: `${stroke[1]} solid ${tint(color.border, 55)}`,
      background: tint(color.text, 2),
      color: neutral.text,
      fontSize: font.size.sm,
      fontWeight: font.weight.medium,
      textAlign: "left",
      transition: `background ${motion.duration.fast} ${motion.ease.standard}, border-color ${motion.duration.fast} ${motion.ease.standard}`,
    },
    [`${paper} button&:hover`]: {
      background: tint(color.text, 6),
      borderColor: color.accent,
    },
    [`${paper} button&[data-active=false]`]: {
      color: neutral.muted,
    },
  },
});

export const commandState = style({
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  color: color.accent,
  flexShrink: 0,
  selectors: {
    "&[data-active=false]": { color: neutral.muted },
  },
});

export const descriptionInput = style([
  field({
    width: "100%",
    color: neutral.text,
    background: tint(color.text, 3),
    borderLeft: `${stroke[2]} solid ${tint(color.border, 85)}`,
    borderRadius: `0 ${radius.xs} ${radius.xs} 0`,
    padding: `${space[1.5]} ${space[2.5]}`,
  }),
  {
    selectors: {
      ...inPaper({ borderLeftColor: color.accent, background: tint(color.text, 6) }, ":focus"),
      ...inPaper(stale, "[data-stale]"),
    },
  },
]);

/** A user block's own heading. */
export const headingInput = field({
  fieldSizing: "content",
  minWidth: "8ch",
  maxWidth: "50%",
  fontSize: "1.1em",
  fontWeight: font.weight.semibold,
  padding: `0 ${space[1.5]}`,
});

export const textarea = field({
  width: "100%",
  resize: "none",
  overflow: "hidden",
  fieldSizing: "content",
  minHeight: "3.8em",
  padding: `${space[2]} ${space[3]}`,
  whiteSpace: "pre-wrap",
});

export const code = field({
  width: "100%",
  padding: `${space[1.5]} ${space[2]}`,
  resize: "vertical",
  fieldSizing: "content",
  minHeight: "5em",
  whiteSpace: "pre-wrap",
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
});

const toolBox = {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  minWidth: 0,
  padding: `${space[0.5]} ${space[1.5]}`,
  color: neutral.muted,
  background: "transparent",
  border: 0,
  borderRadius: radius.sm,
  fontSize: font.size.xs,
  fontWeight: font.weight.normal,
  lineHeight: 1.4,
};

export const tool = style({
  selectors: {
    ...inPaper(toolBox),
    ...inPaper({ color: neutral.text, background: color.hover }, ":hover:enabled"),
  },
});
globalStyle(`${paper} ${tool} > svg.lucide`, { width: vars.icon.sm, height: vars.icon.sm, display: "block" });

export const actions = style({
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  marginLeft: "auto",
  opacity: 0,
  transition: `opacity ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: { [`${block}:hover &, ${block}:focus-within &`]: { opacity: 1 } },
  "@media": { [responsive.touch]: { opacity: 1 } },
});

export const itemList = style({
  display: "grid",
  gap: stroke[1],
  marginTop: space[1],
});

export const blockItem = style({
  position: "relative",
  display: "block",
  padding: `${space[1]} ${space[2]} ${space[1]} ${space[5]}`,
  color: neutral.text,
  border: `${stroke[1]} solid transparent`,
  borderRadius: radius.sm,
  whiteSpace: "pre-wrap",
  fontSize: font.size.sm,
  transition: `background ${motion.duration.fast} ${motion.ease.standard}, border-color ${motion.duration.fast} ${motion.ease.standard}`,
  "::before": {
    content: '"•"',
    position: "absolute",
    left: space[2],
    color: neutral.muted,
  },
  selectors: {
    "&[data-tone=accent]:is(:hover, [data-linked=true])": { background: tint(color.accent, 6), borderColor: color.accent },
    "&[data-tone=gold]:is(:hover, [data-linked=true])": { background: tint(palette.gold, 6), borderColor: palette.gold },
    "&[data-tone=violet]:is(:hover, [data-linked=true])": { background: tint(palette.violet, 6), borderColor: palette.violet },
    "&[data-tone=mint]:is(:hover, [data-linked=true])": { background: tint(palette.mint, 6), borderColor: palette.mint },
    "&[data-tone=sky]:is(:hover, [data-linked=true])": { background: tint(palette.sky, 6), borderColor: palette.sky },
  },
});

export const language = style({
  marginRight: space[2],
  color: neutral.muted,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
});

/** A field with no text to translate stays readable in the English view. */
globalStyle(`${stack} :is(input, textarea):read-only`, { cursor: "default" });

export const errorText = style({
  color: color.danger,
  fontSize: font.size.xs,
});

