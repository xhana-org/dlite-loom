import { responsive } from "../../../shared/tokens/responsive";
import {
  globalStyle,
  keyframes,
  style,
  type GlobalStyleRule,
} from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, layout, stroke, space, size, motion, zIndex, container } = vars;

// Selection is a filled tint (plus a bar on the active workspace), never an outline.
const tint = (color: string, amount: number) =>
  `color-mix(in srgb, ${color} ${amount}%, transparent)`;
const hover = tint(color.text, 6),
  picked = tint(color.text, 9);
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const sidebar = style({
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  overflow: "hidden",
  width: layout.sidebar,
  flex: `0 0 ${layout.sidebar}`,
  borderRight: stroke[1] + " solid " + color.border,
  background: `color-mix(in srgb, ${color.surface} 45%, ${color.bg})`,
  fontSize: font.size.xs,
  userSelect: "none",
  "@media": {
    [responsive.compact]: {
      position:"absolute", insetBlock:0, left:0, zIndex:zIndex.drawer, width:`min(86vw, ${container.sm})`,
      visibility:"hidden", transform:"translateX(-100%)", pointerEvents:"none",
      transition:`transform ${motion.duration.base} ${motion.ease.out}, visibility ${motion.duration.base} ${motion.ease.out}`,
      selectors: {
        "[data-drawer=open] &": { visibility:"visible", transform:"translateX(0)", pointerEvents:"auto" },
      },
    },
    [responsive.medium]: { width: layout.sidebarMedium, flexBasis: layout.sidebarMedium },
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
  borderRadius: radius.full,
  minWidth: 0,
  outline: "none",
};

globalStyle(`${sidebar}${sidebar} :focus-visible`, { outline: "none" });

export const title = style({});
rule(title, {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  height: size[10],
  flex: "0 0 auto",
  padding: `0 ${space[2]} 0 ${space[3.5]}`,
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  letterSpacing: "0.08em",
});
export const list = style({});
rule(list, {
  listStyle: "none",
  margin: 0,
  padding: `0 0 ${space[3]}`,
  overflowY: "auto",
  flex: 1,
  minHeight: 0,
});
export const workspace = style({});
rule(workspace, { paddingBlock: space[0.5] });

export const head = style({});
rule(head, {
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  height: size[8],
  margin: `0 ${space[1.5]}`,
  padding: `0 ${space[1]} 0 ${space[0.5]}`,
  borderRadius: radius.xl,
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
  width: size[1],
  height: size[3.5],
  marginTop: `calc(${size[3.5]} / -2)`,
  borderRadius: radius.xs,
  background: color.accent,
  opacity: 0,
  transition: `opacity ${ease}`,
});
rule(`${workspace}[data-active] > ${head}::before`, { opacity: 1 });
rule(`${head}:has(button:focus-visible)`, {
  boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}`,
});

export const fold = style({});
rule(fold, {
  ...bare,
  display: "grid",
  placeItems: "center",
  width: size[7],
  height: size[7],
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
  paddingInline: space[0.5],
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontWeight: font.weight.semibold,
  letterSpacing: "-0.005em",
});

/** Right slot of a workspace row: the tab count, swapped for ＋ while the row is hovered or focused. */
export const tail = style({});
rule(tail, {
  position: "relative",
  display: "grid",
  placeItems: "center",
  width: size[7],
  height: size[7],
  flex: "0 0 auto",
});
export const count = style({});
rule(count, {
  display: "flex",
  alignItems: "center",
  gap: space[1],
  color: color.textMuted,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
  transition: `opacity ${ease}`,
});
export const icon = style({});
rule(icon, {
  ...bare,
  display: "grid",
  placeItems: "center",
  width: size[7],
  height: size[7],
  color: color.textMuted,
  transition: `background ${ease}, color ${ease}`,
});
rule(`${icon}:hover:enabled`, { background: hover, color: color.text });
rule(`${icon}:disabled`, { opacity: 0.35, cursor: "default" });
rule(`${icon}:focus-visible`, { boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}` });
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
  gap: space[0.5],
  margin: 0,
  padding: `${space[1]} ${space[2]} ${space[3]} ${space[5]}`,
});
export const chip = style({});
rule(chip, {
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  minHeight: size[10],
  padding: `0 ${space[1.5]}`,
  borderRadius: radius.xl,
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
rule(`${chip}[data-worker]`, {
  marginLeft: space[8],
  minHeight: size[8],
});
rule(`${chip}[data-worker]::before`, {
  content: '""',
  position: "absolute",
  left: `calc(-1 * ${vars.icon.md})`,
  top: `calc(-1 * ${space[0.5]})`,
  height: "50%",
  width: space[3],
  borderLeft: `${stroke[1]} solid ${color.line}`,
  borderBottom: `${stroke[1]} solid ${color.line}`,
  borderBottomLeftRadius: radius.lg,
});
rule(`${chip}[data-worker]:has(+ [data-worker])::after`, {
  content: '""',
  position: "absolute",
  left: `calc(-1 * ${vars.icon.md})`,
  insetBlock: 0,
  width: stroke[1],
  background: color.line,
});
rule(`${chip}:hover`, { background: hover, color: color.text });
rule(`${chip}[data-branch]`, {
  color: color.focus,
  background: tint(color.accent, 7),
});
rule(`${chip}[data-shown]`, {
  color: color.focus,
  background: color.active,
});
rule(`${chip}:has(button:focus-visible)`, {
  boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}`,
});
export const glyph = style({});
rule(glyph, {
  display: "grid",
  placeItems: "center",
  width: size[7],
  flexShrink: 0,
});
rule(`${glyph} svg`, { width: vars.icon.md, height: vars.icon.md });
export const chipName = style({});
rule(chipName, {
  ...bare,
  flex: 1,
  textAlign: "left",
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  paddingBlock: space[1.5],
});
rule(`${chip}[data-worker] ${chipName}`, { fontSize: font.size.xs });
export const close = style({});
rule(close, {
  ...bare,
  display: "grid",
  placeItems: "center",
  width: size[7],
  height: size[7],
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
  width: size[1.5],
  height: size[1.5],
  borderRadius: "50%",
  flex: "0 0 auto",
  marginRight: space[1],
  background: color.textMuted,
});
rule(`${dot}[data-state=busy]`, {
  background: color.accent,
  animation: `${pulse} ${motion.duration.loop} ${motion.ease.inOut} infinite`,
});
rule(`${dot}[data-state=choice]`, { background: color.gold });
rule(`${dot}[data-state=done]`, { background: color.accent });
globalStyle(`${sidebar} ${dot}`, {
  "@media": { [responsive.reducedMotion]: { animation: "none" } },
});

export const rename = style({});
rule(rename, {
  flex: 1,
  minWidth: 0,
  width: "100%",
  height: size[5.5],
  font: "inherit",
  fontWeight: "inherit",
  color: color.text,
  background: color.bg,
  border: stroke[1] + " solid " + color.accent,
  borderRadius: radius.xl,
  padding: `0 ${space[1.5]}`,
  outline: "none",
  boxShadow: `0 0 0 3px ${tint(color.accent, 22)}`,
});
rule(`${chip} ${rename}`, { height: size[8], borderRadius: radius.full });
for (const action of [`${tail} > ${icon}`, close]) rule(action, {
  "@media": { [responsive.compact]: { opacity:1 } },
});
rule(count, { "@media": { [responsive.compact]: { display:"none" } } });
