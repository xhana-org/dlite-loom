import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { responsive } from "../tokens/responsive";
import { vars } from "../tokens/theme.css";

const { color, font, icon, motion, radius, size, space, stroke } = vars;
const cardBg = tint(color.raised, 35);
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const compact = responsive.compact;

export const body = style({
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  overscrollBehavior: "contain",
  padding: `${space[1]} ${space[4]} ${space[3]}`,
  "@media": {
    [compact]: {
      padding: `${space[1]} ${space[3]} ${space[3]}`,
    },
  },
});

export const card = style({
  display: "flex",
  flexDirection: "column",
  padding: space[1.5],
  borderRadius: radius.xl,
  background: cardBg,
  gap: space[0.5],
});

export const item = style({});
globalStyle(`button.${item}${item}`, {
  display: "flex",
  alignItems: "center",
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

export const fileRow = style({
  display: "flex",
  alignItems: "center",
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
