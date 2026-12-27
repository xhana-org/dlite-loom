import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { mix, tint } from "../tokens/color";
import { vars } from "../tokens/theme.css";

const { color, font, icon, layout, motion, radius, shadow, space, stroke, zIndex } = vars;

const enter = keyframes({
  from: { opacity: 0, translate: "0 6px" },
  to: { opacity: 1, translate: "0 0" },
});

const enterDown = keyframes({
  from: { opacity: 0, translate: "0 -4px" },
  to: { opacity: 1, translate: "0 0" },
});

export const root = style({
  display: "flex",
  flexDirection: "column",
  gap: space[1.5],
  fontSize: font.size.xs,
  color: color.text,
  animation: `${enter} ${motion.duration.enter} ${motion.ease.out}`,
  selectors: {
    "&[data-mode=chip]": {
      position: "fixed",
      left: "50%",
      bottom: `max(${space[5]}, env(safe-area-inset-bottom))`,
      transform: "translateX(-50%)",
      zIndex: zIndex.toast,
      width: "max-content",
      maxWidth: `min(92vw, ${layout.composer})`,
      padding: `${space[1.5]} ${space[2.5]} ${space[1.5]} ${space[3.5]}`,
      borderRadius: radius["2xl"],
      background: color.surface,
      border: `${stroke[1]} solid ${color.border}`,
      boxShadow: shadow.float,
    },
    "&[data-mode=chip][data-tone=error]": {
      borderColor: tint(color.danger, 45),
    },
    "&[data-mode=inline]": {
      padding: `${space[1.5]} ${space[3]}`,
      marginBlock: space[2],
      borderRadius: radius.xl,
      background: color.surface,
      border: `${stroke[1]} solid ${color.border}`,
    },
    "&[data-mode=inline][data-tone=error]": {
      background: tint(color.danger, 8),
      borderColor: tint(color.danger, 45),
    },
    "&[data-mode=inline][data-tone=warn]": {
      background: tint(color.warning, 8),
      borderColor: tint(color.warning, 40),
    },
    "&[data-mode=overlay]": {
      pointerEvents: "auto",
      padding: `${space[1.5]} ${space[2.5]} ${space[1.5]} ${space[3]}`,
      borderRadius: radius.xl,
      background: color.surface,
      border: `${stroke[1]} solid ${color.border}`,
      boxShadow: shadow.float,
      animation: `${enterDown} ${motion.duration.enter} ${motion.ease.out}`,
    },
    "&[data-mode=overlay][data-tone=error]": {
      background: mix(color.danger, 10, color.surface),
      borderColor: tint(color.danger, 45),
    },
    "&[data-mode=overlay][data-tone=warn]": {
      background: mix(color.warning, 10, color.surface),
      borderColor: tint(color.warning, 40),
    },
  },
});

export const row = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minWidth: 0,
});

export const summary = style({
  flex: "1 1 auto",
  minWidth: 0,
  overflowWrap: "anywhere",
  lineHeight: 1.45,
});

export const detailToggle = style({
  flexShrink: 0,
  padding: `0 ${space[1]}`,
  background: "transparent",
  border: 0,
  color: color.textMuted,
  fontSize: font.size.xs,
  textDecoration: "underline",
  textUnderlineOffset: "2px",
  cursor: "pointer",
  selectors: {
    "&:hover": { color: color.text },
  },
});

export const action = style({
  flexShrink: 0,
  padding: `${space[0.5]} ${space[2.5]}`,
  borderRadius: radius.full,
  background: color.surface,
  border: `${stroke[1]} solid ${color.border}`,
  color: color.text,
  fontSize: font.size.xs,
  cursor: "pointer",
  selectors: {
    "&:hover:enabled": { borderColor: color.textMuted },
  },
});

export const dismiss = style({
  flexShrink: 0,
  display: "grid",
  placeItems: "center",
  padding: space[1],
  background: "transparent",
  border: 0,
  color: color.textMuted,
  cursor: "pointer",
  selectors: {
    "&:hover": { color: color.text },
  },
});
globalStyle(`${dismiss} > svg`, { width: icon.sm, height: icon.sm });

export const detail = style({
  paddingTop: space[1.5],
  borderTop: `${stroke[1]} solid ${color.border}`,
  color: color.textMuted,
  lineHeight: 1.5,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  maxHeight: "32vh",
  overflowY: "auto",
});
