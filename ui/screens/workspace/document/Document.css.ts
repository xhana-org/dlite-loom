export { bar, grow } from "../workspaceParts.css";
import { paper } from "./paper.css";
export { paper };
import { responsive } from "../../../shared/tokens/responsive";
import { style, globalStyle } from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, space, motion, stroke, zIndex } = vars;

export const toggle = style({
  position: "relative",
  isolation: "isolate",
  display: "grid",
  gridTemplateColumns: "repeat(2,1fr)",
  padding: space[1],
  borderRadius: radius.lg,
  background: color.bg,
  border: stroke[1] + " solid " + color.border,
  "::before": {
    content: '""',
    position: "absolute",
    zIndex: zIndex.under,
    insetBlock: space[1],
    left: space[1],
    width: "calc(50% - " + space[1] + ")",
    borderRadius: radius.sm,
    background: color.raised,
    boxShadow: "inset 0 0 0 " + stroke[1] + " " + color.border,
    transition: `transform ${motion.duration.base} ${motion.ease.out}`,
  },
  selectors: { "&[data-preview=true]::before": { transform: "translateX(100%)" } },
});
globalStyle(toggle + " button[aria-pressed]", {
  background: "transparent",
  border: 0,
  color: neutral.muted,
  padding: space[2] + " " + space[3],
  fontWeight: font.weight.semibold,
  transition: `color ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(toggle + "[data-preview] button[aria-pressed=true]", { color: neutral.text, background: "transparent" });
globalStyle(toggle + " button[aria-pressed]:hover", { color: neutral.text });
globalStyle(toggle + "::before", { "@media": { [responsive.reducedMotion]: { transition: "none" } } });

/** Block column. Its inline padding is the gutter the drag handles sit in, clear of the panel edge. */
const gutter = space[8];

export const stack = style({
  display: "grid",
  gap: space[3],
  paddingInline: gutter,
  whiteSpace: "normal",
  lineHeight: 1.6,
  "@media": {
    /** Compact: keep only the handle's width on the left, none on the right, and reach into the paper's own padding. */
    [responsive.compact]: {
      paddingLeft: `calc(${space[6]} + ${space[1]})`,
      paddingRight: 0,
      marginInline: `calc(-1 * ${space[3]})`,
    },
  },
});

/**
 * The workspace styles every button and field globally (`.layout button`, one class plus one element).
 * Document controls restate their look under `paper` (two classes) so theirs wins.
 */
const inPaper = (rules: Record<string, unknown>, state = "") => ({ [`${paper} &${state}`]: rules });

/** A Notion-style block: borderless, revealing its handle and tools only on hover or focus. */
export const block = style({
  position: "relative",
  display: "grid",
  gap: space[1],
  paddingBlock: space[1],
  color: neutral.text,
  transition: `opacity ${motion.duration.fast} ${motion.ease.standard}`,
  selectors: {
    "&[data-dragging=true]": { opacity: 0.4 },
    "&[data-drop]::after": {
      content: '""',
      position: "absolute",
      insetInline: 0,
      height: stroke[2],
      borderRadius: radius.full,
      background: color.accent,
      pointerEvents: "none",
    },
    "&[data-drop=before]::after": { top: `calc(-1 * ${space[1.5]})` },
    "&[data-drop=after]::after": { bottom: `calc(-1 * ${space[1.5]})` },
  },
});

export const pageInfo = style({
  display: "grid",
  gap: space[1.5],
  paddingBottom: space[3],
  marginBottom: space[2],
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

/** An editable field: a soft fill instead of an outline. */
const fill = {
  minWidth: 0,
  color: neutral.text,
  background: color.surface,
  border: 0,
  outline: "none",
  borderRadius: radius.md,
  padding: `${space[1]} ${space[2]}`,
  fontFamily: "inherit",
  fontSize: "inherit",
  lineHeight: "inherit",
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

export const descriptionInput = field({ width: "100%", color: neutral.muted });

/** A user block's own heading. */
export const headingInput = field({
  fieldSizing: "content",
  minWidth: "8ch",
  maxWidth: "50%",
  fontSize: "1.1em",
  fontWeight: font.weight.semibold,
  padding: `0 ${space[1.5]}`,
});

/** A user block's own muted note. */
export const noteInput = field({
  fieldSizing: "content",
  minWidth: "10ch",
  maxWidth: "40%",
  color: neutral.muted,
  fontSize: font.size.xs,
  padding: `${space[0.5]} ${space[1.5]}`,
});

export const textarea = field({
  width: "100%",
  resize: "none",
  fieldSizing: "content",
  minHeight: "3.8em",
  padding: `${space[2]} ${space[3]}`,
  whiteSpace: "pre-wrap",
});

export const code = field({
  width: "100%",
  padding: `${space[1.5]} ${space[2]}`,
  background: color.surface,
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
    ...inPaper({ color: neutral.text, background: color.hover }, "[aria-expanded=true]"),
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

/** The app's lead-in for an auto section, opened only to edit it. */
export const guide = style({
  display: "grid",
  gap: space[1],
  marginTop: space[0.5],
});

export const guideHead = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
});

export const guideActions = style({
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  marginLeft: "auto",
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
  borderRadius: radius.sm,
  whiteSpace: "pre-wrap",
  fontSize: font.size.sm,
  "::before": {
    content: '"•"',
    position: "absolute",
    left: space[2],
    color: neutral.muted,
  },
  ":hover": { background: color.hover },
});

export const language = style({
  marginRight: space[2],
  color: neutral.muted,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
});

export const importBox = style({
  display: "grid",
  gap: space[2],
  marginBottom: space[4],
  marginInline: gutter,
  padding: space[3],
  borderRadius: radius.md,
  background: color.raised,
  borderLeft: stroke[4] + " solid " + color.accent,
});

export const errorText = style({
  color: color.danger,
  fontSize: font.size.xs,
});

export const importActions = style({
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  marginLeft: "auto",
});
