import { motion } from "../../../shared/tokens/motion";
import { responsive } from "../../../shared/tokens/responsive";
import {
  globalStyle,
  keyframes,
  style,
  type GlobalStyleRule,
} from "@vanilla-extract/css";
import { neutral, vars } from "../../../shared/tokens/theme.css";

const { color, space, control, font, radius } = vars;

// Selection is a filled tint (plus a bar on the active workspace), never an outline.
const tint = (color: string, amount: number) =>
  `color-mix(in srgb, ${color} ${amount}%, transparent)`;
const hover = tint(color.text, 6),
  picked = tint(color.text, 9);
const ease = motion.feedback;

export const sidebar = style({
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  overflow: "hidden",
  width: control.sidebar,
  flex: `0 0 ${control.sidebar}`,
  borderRight: "1px solid " + neutral.border,
  background: `color-mix(in srgb, ${color.surface} 45%, ${color.bg})`,
  fontSize: font.size.sm,
  userSelect: "none",
  "@media": {
    [responsive.compact]: {
      position:"absolute", insetBlock:0, left:0, zIndex:31, width:"min(86vw,22rem)",
      visibility:"hidden", transform:"translateX(-100%)", pointerEvents:"none",
      transition:`transform ${motion.slide}, visibility ${motion.slide}`,
      selectors: {
        "[data-drawer=open] &": { visibility:"visible", transform:"translateX(0)", pointerEvents:"auto" },
      },
    },
    [responsive.medium]: { width: "13rem", flexBasis: "13rem" },
  },
});
/** Sidebar rules sit under `.sidebar` so they beat the workspace's global `button`/`input` look. */
const rule = (selector: string, props: GlobalStyleRule) =>
  globalStyle(`${sidebar} ${selector}`, props);
const bare: GlobalStyleRule = {
  background: "transparent",
  border: "none",
  padding: 0,
  margin: 0,
  color: "inherit",
  font: "inherit",
  cursor: "pointer",
  borderRadius: radius.pill,
  minWidth: 0,
  outline: "none",
};

globalStyle(`${sidebar}${sidebar} :focus-visible`, { outline: "none" });

export const title = style({});
rule(title, {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  height: 40,
  flex: "0 0 auto",
  padding: `0 ${space.sm} 0 14px`,
  color: color.textMuted,
  fontSize: font.size.sm,
  fontWeight: 600,
  letterSpacing: "0.08em",
});
export const list = style({});
rule(list, {
  listStyle: "none",
  margin: 0,
  padding: `0 0 ${space.md}`,
  overflowY: "auto",
  flex: 1,
  minHeight: 0,
});
export const workspace = style({});
rule(workspace, { paddingBlock: 1 });

export const head = style({});
rule(head, {
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: 2,
  height: control.target,
  margin: `0 ${space.tight}`,
  padding: `0 ${space.xs} 0 ${space.hair}`,
  borderRadius: control.radius,
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}`,
});
rule(`${head}:hover`, { background: hover, color: color.text });
rule(`${workspace}[data-active] > ${head}`, {
  background: picked,
  color: color.text,
});
rule(`${head}::before`, {
  content: '""',
  position: "absolute",
  left: 0,
  top: "50%",
  width: 3,
  height: 14,
  marginTop: -7,
  borderRadius: 2,
  background: color.accentCalm,
  opacity: 0,
  transition: `opacity ${ease}`,
});
rule(`${workspace}[data-active] > ${head}::before`, { opacity: 1 });
rule(`${head}:has(button:focus-visible)`, {
  boxShadow: `inset 0 0 0 2px ${color.accentCalm}`,
});

export const fold = style({});
rule(fold, {
  ...bare,
  display: "grid",
  placeItems: "center",
  width: control.compact,
  height: control.compact,
  flex: "0 0 auto",
  color: color.textMuted,
});
rule(`${fold}:hover`, { color: color.text });
rule(`${fold} svg`, { transition: `transform ${ease}` });
rule(`${fold}[aria-expanded=true] svg`, { transform: "rotate(90deg)" });

export const name = style({});
rule(name, {
  ...bare,
  flex: 1,
  height: "100%",
  textAlign: "left",
  paddingInline: 2,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontWeight: 600,
  letterSpacing: "-0.005em",
});

/** Right slot of a workspace row: the tab count, swapped for ＋ while the row is hovered or focused. */
export const tail = style({});
rule(tail, {
  position: "relative",
  display: "grid",
  placeItems: "center",
  width: control.compact,
  height: control.compact,
  flex: "0 0 auto",
});
export const count = style({});
rule(count, {
  display: "flex",
  alignItems: "center",
  gap: 4,
  color: color.textMuted,
  fontSize: font.size.sm,
  fontVariantNumeric: "tabular-nums",
  transition: `opacity ${ease}`,
});
export const icon = style({});
rule(icon, {
  ...bare,
  display: "grid",
  placeItems: "center",
  width: control.compact,
  height: control.compact,
  color: color.textMuted,
  transition: `background ${ease}, color ${ease}`,
});
rule(`${icon}:hover:enabled`, { background: hover, color: color.text });
rule(`${icon}:disabled`, { opacity: 0.35, cursor: "default" });
rule(`${icon}:focus-visible`, { boxShadow: `inset 0 0 0 2px ${color.accentCalm}` });
rule(`${tail} > ${icon}`, { position: "absolute", inset: 0, opacity: 0 });
rule(`${head}:is(:hover,:focus-within) ${tail} > ${icon}`, { opacity: 1 });
rule(`${head}:is(:hover,:focus-within) ${tail} > ${icon}:disabled`, {
  opacity: 0.35,
});
rule(`${head}:is(:hover,:focus-within) ${count}`, { opacity: 0 });

export const chips = style({});
rule(chips, {
  display: "flex",
  flexDirection: "column",
  listStyle: "none",
  gap: space.hair,
  margin: 0,
  padding: `${space.xs} ${space.sm} ${space.md} ${space.lg}`,
});
export const chip = style({});
rule(chip, {
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: space.hair,
  minHeight: control.terminalRow,
  padding: `0 ${space.tight}`,
  borderRadius: control.radius,
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
rule(`${chip}[data-worker]`, {
  marginLeft: control.target,
  minHeight: control.target,
});
rule(`${chip}[data-worker]::before`, {
  content: '""',
  position: "absolute",
  left: `calc(-1 * ${control.icon})`,
  top: `calc(-1 * ${space.hair})`,
  height: "50%",
  width: space.md,
  borderLeft: `${control.stroke} solid ${control.line}`,
  borderBottom: `${control.stroke} solid ${control.line}`,
  borderBottomLeftRadius: radius.md,
});
rule(`${chip}[data-worker]:has(+ [data-worker])::after`, {
  content: '""',
  position: "absolute",
  left: `calc(-1 * ${control.icon})`,
  insetBlock: 0,
  width: control.stroke,
  background: control.line,
});
rule(`${chip}:hover`, { background: hover, color: color.text });
rule(`${chip}[data-branch]`, {
  color: control.focus,
  background: tint(color.accentCalm, 7),
});
rule(`${chip}[data-shown]`, {
  color: control.focus,
  background: control.active,
});
rule(`${chip}:has(button:focus-visible)`, {
  boxShadow: `inset 0 0 0 ${control.ring} ${color.accentCalm}`,
});
export const glyph = style({});
rule(glyph, {
  display: "grid",
  placeItems: "center",
  width: control.compact,
  flexShrink: 0,
});
rule(`${glyph} svg`, { width: control.icon, height: control.icon });
export const chipName = style({});
rule(chipName, {
  ...bare,
  flex: 1,
  textAlign: "left",
  fontSize: font.size.md,
  fontWeight: 500,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  paddingBlock: space.tight,
});
rule(`${chip}[data-worker] ${chipName}`, { fontSize: font.size.sm });
export const close = style({});
rule(close, {
  ...bare,
  display: "grid",
  placeItems: "center",
  width: control.compact,
  height: control.compact,
  flexShrink: 0,
  color: color.textMuted,
  opacity: 0,
  transition: `opacity ${ease}, background ${ease}`,
});
rule(`${chip}:is(:hover,:focus-within) ${close}`, { opacity: 1 });
rule(`${close}:hover`, { background: tint(color.danger, 18), color: color.danger });
rule(`${chip} ${icon}`, { flexShrink: 0 });

/** Activity dot: an agent working, asking, or done while the tab was out of sight. */
const pulse = keyframes({
  "0%, 100%": { opacity: 1 },
  "50%": { opacity: 0.35 },
});
export const dot = style({});
rule(dot, {
  width: 6,
  height: 6,
  borderRadius: "50%",
  flex: "0 0 auto",
  marginRight: 4,
  background: color.textMuted,
});
rule(`${dot}[data-state=busy]`, {
  background: color.accentCalm,
  animation: `${pulse} ${motion.pulse} infinite`,
});
rule(`${dot}[data-state=choice]`, { background: color.gold });
rule(`${dot}[data-state=done]`, { background: color.accentCalm });
globalStyle(`${sidebar} ${dot}`, {
  "@media": { [responsive.reducedMotion]: { animation: "none" } },
});

export const rename = style({});
rule(rename, {
  flex: 1,
  minWidth: 0,
  width: "100%",
  height: 22,
  font: "inherit",
  fontWeight: "inherit",
  color: color.text,
  background: color.bg,
  border: "1px solid " + color.accentCalm,
  borderRadius: control.radius,
  padding: "0 6px",
  outline: "none",
  boxShadow: `0 0 0 3px ${tint(color.accentCalm, 22)}`,
});
rule(`${chip} ${rename}`, { height: control.target, borderRadius: radius.pill });
for (const action of [`${tail} > ${icon}`, close]) rule(action, {
  "@media": { [responsive.compact]: { opacity:1 } },
});
rule(count, { "@media": { [responsive.compact]: { display:"none" } } });
