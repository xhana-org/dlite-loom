import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../../../shared/tokens/color";
import { container, responsive } from "../../../shared/tokens/responsive";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, git, icon, motion, radius, size, space, stroke } = vars;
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
  display: "flex",
  alignItems: "center",
  gap: space[1],
  flexShrink: 0,
  marginInline: space[2],
  padding: `${space[1]} ${space[1.5]}`,
  borderRadius: radius.lg,
  background: color.surface,
});

export const crumbs = style({
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  flex: 1,
  minWidth: 0,
  overflowX: "auto",
  scrollbarWidth: "none",
});

export const sep = style({ width: icon.sm, height: icon.sm, flexShrink: 0, color: color.textMuted, opacity: 0.6 });

export const crumb = style({});
globalStyle(`button.${crumb}${crumb}`, {
  flexShrink: 0,
  height: size[7],
  padding: `0 ${space[2]}`,
  border: "none",
  borderRadius: radius.md,
  background: "transparent",
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${crumb}${crumb}:hover:enabled`, { background: tint(color.text, 8), color: color.text });
globalStyle(`button.${crumb}${crumb}[data-current=yes]`, { color: color.text, fontWeight: font.weight.semibold, cursor: "default" });

export const up = style({});
globalStyle(`button.${up}${up}`, {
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
globalStyle(`button.${up}${up}:hover:enabled`, { background: tint(color.text, 8), color: color.text });
globalStyle(`button.${up}${up}:disabled`, { opacity: 0.35, cursor: "default" });
globalStyle(`button.${up}${up}[aria-label] > svg.lucide`, { width: icon.md, height: icon.md });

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

export const folderGroup = style({ minWidth: 0, display: "flex", flexDirection: "column", gap: space[0.5] });

export const treeBranch = style({
  marginLeft: space[2.5],
  paddingLeft: space[2],
  borderLeft: `${stroke[1]} solid ${tint(color.border, 65)}`,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
});

export const folderRow = style({
  display: "flex",
  alignItems: "center",
  minWidth: 0,
  paddingRight: space[0.5],
  borderRadius: radius.md,
  transition: `background ${ease}, opacity ${ease}`,
  selectors: {
    "&:hover": { background: color.hover },
    "&[data-cut=yes]": { opacity: 0.45 },
  },
});

const rowButton = {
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
  textAlign: "left" as const,
  cursor: "pointer",
  outline: "none",
  "@media": { [responsive.touch]: { minHeight: size[9] } },
};

export const folderToggle = style({
  ...rowButton,
  flex: 1,
  selectors: {
    "&:focus-visible": { boxShadow: `inset 0 0 0 ${stroke[1]} ${color.accent}` },
    "&[data-afloat]": { background: color.surface },
  },
});

export const fileBtn = style({
  ...rowButton,
  width: "100%",
  flexShrink: 0,
  transition: `background ${ease}, opacity ${ease}`,
  selectors: {
    "&:hover": { background: color.hover },
    "&:focus-visible": { boxShadow: `inset 0 0 0 ${stroke[1]} ${color.accent}` },
    "&[data-cut=yes]": { opacity: 0.45 },
    "&[data-afloat]": { background: color.surface },
  },
});

export const treeChevron = style({
  width: icon.sm,
  height: icon.sm,
  flexShrink: 0,
  color: color.textMuted,
  transition: `transform ${ease}`,
  selectors: { "&[data-open=yes]": { transform: "rotate(90deg)" } },
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});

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

export const fileSpacer = style({ width: icon.sm, flexShrink: 0 });
export const folderIcon = style({ display: "grid", placeItems: "center", flexShrink: 0, color: color.accent });
export const fileIcon = style({ width: icon.lg, height: icon.lg, flexShrink: 0, color: color.textMuted });

export const label = style({ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
globalStyle(`${fileBtn} > .${label}`, { flex: "0 1 auto" });

export const diffMeta = style({
  flex: "none",
  marginInlineStart: space[1],
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
});
export const diffPlus = style({ color: git.added });
export const diffMinus = style({ color: git.removed });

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
