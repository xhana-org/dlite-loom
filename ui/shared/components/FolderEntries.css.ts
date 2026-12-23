import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { container, responsive } from "../tokens/responsive";
import { vars } from "../tokens/theme.css";

const { color, font, icon, motion, radius, size, space, stroke } = vars;
const cardBg = tint(color.raised, 35);
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const compact = responsive.compact;

export const body = style({
  flex: 1,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  padding: `${space[1]} ${space[4]} ${space[3]}`,
  "@media": {
    [compact]: {
      padding: `${space[1]} ${space[3]} ${space[3]}`,
    },
  },
  "@container": {
    [container.narrow]: {
      padding: `${space[1]} ${space[3]} ${space[3]}`,
    },
  },
});

export const cardWrap = style({
  position: "relative",
  flex: "0 1 auto",
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
});

export const card = style({
  flex: "1 1 auto",
  minHeight: 0,
  overflowY: "auto",
  overscrollBehavior: "contain",
  scrollbarWidth: "none",
  display: "flex",
  flexDirection: "column",
  padding: space[1.5],
  borderRadius: radius.xl,
  background: cardBg,
  gap: space[0.5],
  selectors: {
    "&::-webkit-scrollbar": { display: "none" },
  },
});

export const thumb = style({
  position: "absolute",
  top: "var(--thumb-y, 0px)",
  right: "3px",
  width: "5px",
  height: "var(--thumb-h, 0px)",
  borderRadius: radius.full,
  background: tint(color.text, 28),
  opacity: 0,
  pointerEvents: "none",
  transition: `opacity ${ease}, background ${ease}`,
  selectors: {
    "&[data-show=yes]": { pointerEvents: "auto", cursor: "grab" },
    "&[data-show=yes][data-active=yes]": { opacity: 1 },
    "&[data-show=yes]:hover": { background: tint(color.text, 45) },
  },
});
globalStyle(`${cardWrap}:hover > .${thumb}[data-show=yes]`, { opacity: 0.85 });

export const renameRow = style({
  display: "flex",
  alignItems: "center",
  flexShrink: 0,
  gap: space[2.5],
  width: "100%",
  minHeight: size[10],
  padding: `${space[1.5]} ${space[3]}`,
  borderRadius: radius.lg,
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

export const item = style({});
globalStyle(`button.${item}${item}`, {
  display: "flex",
  alignItems: "center",
  flexShrink: 0,
  gap: space[2.5],
  width: "100%",
  minHeight: size[10],
  padding: `${space[1.5]} ${space[3]}`,
  border: "none",
  borderRadius: radius.lg,
  background: "transparent",
  color: color.text,
  fontSize: font.size.sm,
  textAlign: "left",
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${item}${item}:hover:enabled`, {
  background: color.selected,
});
globalStyle(`button.${item}${item}:disabled`, {
  opacity: 0.5,
  cursor: "default",
});
globalStyle(`button.${item}${item}[data-cut=yes]`, {
  opacity: 0.45,
});

export const fileRow = style({
  display: "flex",
  alignItems: "center",
  flexShrink: 0,
  gap: space[2.5],
  width: "100%",
  minHeight: size[10],
  padding: `${space[1.5]} ${space[3]}`,
  borderRadius: radius.lg,
  color: color.textMuted,
  fontSize: font.size.sm,
});

export const folderIcon = style({
  width: icon.md,
  height: icon.md,
  flexShrink: 0,
  color: color.accent,
});

export const fileIcon = style({
  width: icon.md,
  height: icon.md,
  flexShrink: 0,
  color: color.textMuted,
});

export const itemLabel = style({
  flex: 1,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const chevron = style({
  width: icon.sm,
  height: icon.sm,
  flexShrink: 0,
  color: color.textMuted,
  opacity: 0.65,
});

export const divider = style({
  flexShrink: 0,
  height: stroke[1],
  margin: `${space[1.5]} ${space[2]}`,
  background: tint(color.text, 8),
});

export const empty = style({
  margin: 0,
  padding: `${space[6]} ${space[3]}`,
  textAlign: "center",
  color: color.textMuted,
  fontSize: font.size.sm,
});

export const status = style({
  margin: `${space[2]} 0 0`,
  paddingInline: space[2],
  fontSize: font.size.xs,
  color: color.textMuted,
  selectors: {
    "&[data-error=yes]": { color: color.danger },
  },
});
