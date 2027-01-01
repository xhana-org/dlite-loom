import type { StyleRule } from "@vanilla-extract/css";
import { tint } from "./color";
import { responsive } from "./responsive";
import { vars } from "./theme.css";

const { color, font, git, icon, motion, radius, size, space, stroke } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

/** Vertical group wrapping a folder row and its expanded child branch. */
export const treeGroup: StyleRule = {
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
};

/** Indented child branch with a vertical hierarchy guide line. */
export const treeBranch: StyleRule = {
  marginLeft: space[2.5],
  paddingLeft: space[2],
  borderLeft: `${stroke[1]} solid ${tint(color.border, 65)}`,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
};

/** Outer container for a tree row that hosts a primary button plus trailing actions. */
export const treeRow: StyleRule = {
  display: "flex",
  alignItems: "center",
  minWidth: 0,
  paddingRight: space[0.5],
  borderRadius: radius.md,
  transition: `background ${ease}, opacity ${ease}`,
};

/** Interactive row surface shared by folder toggles, file items, and drilldown rows. */
export const treeRowButton: StyleRule = {
  display: "flex",
  alignItems: "center",
  gap: space[1.5],
  minWidth: 0,
  minHeight: size[7],
  padding: `${space[0.5]} ${space[1.5]}`,
  border: "none",
  borderRadius: radius.md,
  background: "transparent",
  color: color.text,
  fontSize: font.size.sm,
  textAlign: "left",
  cursor: "pointer",
  outline: "none",
  "@media": { [responsive.touch]: { minHeight: size[9] } },
};

/** Focus ring for keyboard navigation on tree row buttons. */
export const treeFocusRing = `inset 0 0 0 ${stroke[1]} ${color.accent}`;

/** Disclosure chevron that rotates 90deg when `data-open="yes"`. */
export const treeChevron: StyleRule = {
  width: icon.sm,
  height: icon.sm,
  flexShrink: 0,
  color: color.textMuted,
  transition: `transform ${ease}`,
  selectors: { "&[data-open=yes]": { transform: "rotate(90deg)" } },
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
};

/** Placeholder matching the chevron width so file icons align with folder icons. */
export const treeSpacer: StyleRule = {
  width: icon.sm,
  flexShrink: 0,
};

/** Wrapper for folder `FileIcon` glyphs. */
export const treeFolderIcon: StyleRule = {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  color: color.accent,
};

/** Sizing and fallback color for file `FileIcon` glyphs. */
export const treeFileIcon: StyleRule = {
  width: icon.lg,
  height: icon.lg,
  flexShrink: 0,
  color: color.textMuted,
};

/** Single-line ellipsized entry name. */
export const treeLabel: StyleRule = {
  flex: 1,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

/** Compact monospace +/- diff counts shown inline on tree rows. */
export const treeDiffMeta: StyleRule = {
  flex: "none",
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
};

export const treeDiffPlus: StyleRule = { color: git.added };
export const treeDiffMinus: StyleRule = { color: git.removed };
