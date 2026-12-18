import { globalStyle, style } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { vars } from "../tokens/theme.css";
import { sheet } from "./Sheet.css";

const { color, radius, font, space, size } = vars;
const height = size[12];

export const trigger = style({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minWidth: "5.5em",
  height: size[10],
  padding: `0 ${space[3]}`,
  borderRadius: radius.full,
  border: 0,
  background: tint(color.text, 6),
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  fontVariantNumeric: "tabular-nums",
  cursor: "pointer",
  selectors: {
    "&:enabled:hover": { background: tint(color.text, 9) },
    "&:disabled": { opacity: 0.4, cursor: "default" },
  },
});

export const track = style({
  position: "relative",
  "::before": {
    content: '""',
    position: "absolute",
    insetInline: 0,
    top: "50%",
    transform: "translateY(-50%)",
    height,
    background: tint(color.text, 7),
    borderRadius: radius.xl,
    pointerEvents: "none",
  },
});

export const columns = style({
  position: "relative",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1],
});

export const sep = style({
  flexShrink: 0,
  color: color.text,
  fontSize: font.size.base,
  fontWeight: font.weight.semibold,
  userSelect: "none",
  pointerEvents: "none",
});

export const wheel = style({
  position: "relative",
  flex: "1 1 0",
  minWidth: 0,
  height: `calc(5 * ${height})`,
  boxSizing: "border-box",
  paddingBlock: `calc(2 * ${height})`,
  overflowY: "auto",
  overscrollBehavior: "contain",
  scrollSnapType: "y mandatory",
  scrollbarWidth: "none",
  outline: "none",
  touchAction: "pan-y",
  maskImage: "linear-gradient(transparent, black 37%, black 63%, transparent)",
  WebkitMaskImage: "linear-gradient(transparent, black 37%, black 63%, transparent)",
  selectors: {
    [`${columns}[data-dual=yes] &`]: { maxWidth: "8em" },
  },
});

// Higher specificity than MainShell's `${layout} *` scrollbar-width: thin rule so scrollbars never appear.
globalStyle(`dialog${sheet}, ${sheet} ${wheel}`, {
  scrollbarWidth: "none",
});
globalStyle(`dialog${sheet}::-webkit-scrollbar, ${sheet} ${wheel}::-webkit-scrollbar`, {
  display: "none",
  width: 0,
  height: 0,
});

export const row = style({
  height,
  lineHeight: height,
  scrollSnapAlign: "center",
  textAlign: "center",
  cursor: "pointer",
  paddingInline: space[2],
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  fontSize: font.size.base,
  fontVariantNumeric: "tabular-nums",
  color: color.textMuted,
  userSelect: "none",
  selectors: {
    "&[aria-selected=true]": { color: color.text, fontWeight: font.weight.semibold },
  },
});
