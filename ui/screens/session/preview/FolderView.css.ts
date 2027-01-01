import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { container, responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";
import {
  treeBranch as treeBranchBase,
  treeChevron as treeChevronBase,
  treeDiffMeta,
  treeDiffMinus,
  treeDiffPlus,
  treeFileIcon,
  treeFocusRing,
  treeFolderIcon,
  treeGroup,
  treeLabel,
  treeRow,
  treeRowButton,
  treeSpacer,
} from "../../../shared/tokens/tree";

const { color, font, icon, motion, radius, size, space, stroke } = vars;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const frame = style({
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  paddingTop: space[2],
  gap: space[1.5],
  "@container": { [container.narrow]: { paddingTop: space[2] } },
});

export const bar = style({
  marginInline: space[2],
});

export const searchBtn = style({});
globalStyle(`button.${searchBtn}${searchBtn}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[8],
  height: size[8],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}, opacity ${ease}`,
});
globalStyle(`button.${searchBtn}${searchBtn}:hover:enabled`, { background: tint(color.text, 8), color: color.text });
globalStyle(`button.${searchBtn}${searchBtn}[data-active=yes]`, { background: tint(color.accent, 16), color: color.accent });
globalStyle(`button.${searchBtn}${searchBtn}:disabled`, { opacity: 0.35, cursor: "default" });
globalStyle(`button.${searchBtn}${searchBtn}[aria-label] > svg.lucide`, { width: icon.md, height: icon.md });

export const card = style({
  flex: "1 1 auto",
  minHeight: 0,
  margin: `0 ${space[2]} ${space[3]}`,
  padding: space[1.5],
  borderRadius: radius.lg,
  background: color.surface,
  overflowY: "auto",
  overscrollBehavior: "contain",
  scrollbarWidth: "thin",
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
});

export const folderGroup = style(treeGroup);
export const treeBranch = style(treeBranchBase);

export const folderRow = style({
  ...treeRow,
  selectors: {
    "&:hover": { background: color.hover },
    "&[data-selected=yes]": { background: tint(color.accent, 14) },
    "&[data-selected=yes]:hover": { background: tint(color.accent, 18) },
    "&[data-cut=yes]": { opacity: 0.45 },
  },
});

export const folderToggle = style({
  ...treeRowButton,
  flex: 1,
  selectors: {
    "&:focus-visible": { boxShadow: treeFocusRing },
    "&[data-afloat]": { background: color.surface },
  },
});

export const fileBtn = style({
  ...treeRowButton,
  width: "100%",
  flexShrink: 0,
  transition: `background ${ease}, opacity ${ease}`,
  selectors: {
    "&:hover": { background: color.hover },
    "&[data-selected=yes]": { background: tint(color.accent, 14) },
    "&[data-selected=yes]:hover": { background: tint(color.accent, 18) },
    "&:focus-visible": { boxShadow: treeFocusRing },
    "&[data-cut=yes]": { opacity: 0.45 },
    "&[data-afloat]": { background: color.surface },
  },
});

export const treeChevron = style(treeChevronBase);

export const enterBtn = style({});
globalStyle(`button.${enterBtn}${enterBtn}`, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: size[6.5],
  height: size[6.5],
  padding: 0,
  border: "none",
  borderRadius: radius.sm,
  background: "transparent",
  color: color.textMuted,
  opacity: 0.55,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}, opacity ${ease}`,
  "@media": { [responsive.touch]: { width: size[8], height: size[8], opacity: 0.8 } },
});
globalStyle(`${folderRow}:hover button.${enterBtn}${enterBtn}, button.${enterBtn}${enterBtn}:focus-visible`, { opacity: 1 });
globalStyle(`button.${enterBtn}${enterBtn}:hover:enabled`, { background: tint(color.text, 10), color: color.text });
globalStyle(`button.${enterBtn}${enterBtn}:disabled`, { opacity: 0.3, cursor: "default" });
globalStyle(`button.${enterBtn}${enterBtn} > svg.lucide`, { width: icon.sm, height: icon.sm });

export const fileSpacer = style(treeSpacer);
export const folderIcon = style(treeFolderIcon);
export const fileIcon = style(treeFileIcon);

export const label = style(treeLabel);
globalStyle(`${fileBtn} > .${label}`, { flex: "0 1 auto" });

export const diffMeta = style({
  ...treeDiffMeta,
  marginInlineStart: space[1],
});
export const diffPlus = style(treeDiffPlus);
export const diffMinus = style(treeDiffMinus);

export const renameRow = style({
  display: "flex",
  alignItems: "center",
  flexShrink: 0,
  gap: space[1.5],
  width: "100%",
  minHeight: size[7],
  padding: `${space[0.5]} ${space[1.5]}`,
  borderRadius: radius.md,
  background: color.selected,
});

export const renameInput = style({
  flex: 1,
  minWidth: 0,
  padding: `${space[0.5]} ${space[1.5]}`,
  border: `${stroke[1]} solid ${color.accent}`,
  borderRadius: radius.sm,
  background: color.bg,
  color: color.text,
  fontSize: font.size.sm,
  fontFamily: "inherit",
  outline: "none",
});

export const branchNote = style({
  margin: 0,
  padding: `${space[0.5]} ${space[2]}`,
  fontSize: font.size.xs,
  color: color.textMuted,
  selectors: { "&[data-error=yes]": { color: color.danger } },
});

export const loadMore = style({});
globalStyle(`button.${loadMore}${loadMore}`, {
  alignSelf: "flex-start",
  height: size[6.5],
  margin: `${space[0.5]} ${space[1.5]}`,
  padding: `0 ${space[2.5]}`,
  border: "none",
  borderRadius: radius.full,
  background: tint(color.text, 6),
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${loadMore}${loadMore}:hover:enabled`, { background: color.selected, color: color.text });
globalStyle(`button.${loadMore}${loadMore}:disabled`, { opacity: 0.4, cursor: "default" });

export const empty = style({ margin: 0, padding: `${space[6]} ${space[3]}`, textAlign: "center", color: color.textMuted, fontSize: font.size.sm });
export const status = style({
  margin: `${space[2]} 0 0`,
  paddingInline: space[2],
  fontSize: font.size.xs,
  color: color.textMuted,
  selectors: { "&[data-error=yes]": { color: color.danger } },
});

export const pager = style({ display: "flex", justifyContent: "center", flexShrink: 0, gap: space[2], paddingTop: space[3] });
export const step = style({});
globalStyle(`button.${step}${step}`, {
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  height: size[8],
  padding: `0 ${space[3]}`,
  border: "none",
  borderRadius: radius.full,
  background: tint(color.text, 6),
  color: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  transition: `background ${ease}, opacity ${ease}`,
});
globalStyle(`button.${step}${step}:hover:enabled`, { background: color.selected });
globalStyle(`button.${step}${step}:disabled`, { opacity: 0.35, cursor: "default" });
globalStyle(`button.${step}${step} > svg`, { width: icon.sm, height: icon.sm });
