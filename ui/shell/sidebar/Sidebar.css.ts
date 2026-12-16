import { responsive } from "../../shared/tokens/responsive";
import {
  globalStyle,
  keyframes,
  style,
  type GlobalStyleRule,
} from "@vanilla-extract/css";
import { mix, tint } from "../../shared/tokens/color";
import { neutral, vars } from "../../shared/tokens/theme.css";

const { color, font, radius, layout, stroke, space, size, motion, zIndex, container } = vars;

const hover = tint(color.text, 5);
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const sidebar = style({
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  overflow: "hidden",
  width: `calc(${layout.sidebar} * var(--sidebar-scale, 1))`,
  flex: `0 0 calc(${layout.sidebar} * var(--sidebar-scale, 1))`,
  borderRight: stroke[1] + " solid " + color.border,
  background: mix(color.surface, 35, color.bg),
  fontSize: font.size.xs,
  userSelect: "none",
  "@media": {
    [responsive.compact]: {
      position:"absolute", insetBlock:0, left:0, zIndex:zIndex.drawer, width:`min(86vw, ${container.sm})`, touchAction:"pan-y pinch-zoom",
      visibility:"hidden", transform:"translateX(-100%)", pointerEvents:"none",
      transition:`transform ${motion.duration.base} ${motion.ease.out}, visibility ${motion.duration.base} ${motion.ease.out}`,
      selectors: {
        "[data-drawer=open] &": { visibility:"visible", transform:"translateX(0)", pointerEvents:"auto" },
        // The finger holds the drawer: it tracks without easing, and letting go eases from wherever it is.
        "[data-pull] &": { visibility:"visible", transform:"translateX(calc((var(--pull) - 1) * 100%))", transition:"none" },
      },
    },
    [responsive.medium]: {
      width: `calc(${layout.sidebarMedium} * var(--sidebar-scale, 1))`,
      flexBasis: `calc(${layout.sidebarMedium} * var(--sidebar-scale, 1))`,
    },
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
  gap: space[3],
  flex: "0 0 auto",
  marginInline: space[3],
  padding: `${space[2]} 0 ${space[2]} ${space[1]}`,
});
rule(`${title}::after`, {
  content: '""',
  flex: 1,
  height: stroke[1],
  background: tint(color.text, 14),
});
rule(`${title}[data-has-nav]`, {
  justifyContent: "space-between",
  gap: space[2],
  paddingInlineStart: 0,
});
rule(`${title}[data-has-nav]::after`, { display: "none" });
rule(`${title} h2`, {
  margin: `0 0 0 ${space[2]}`,
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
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
export const footer = style({});
rule(footer, {
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: space[1],
  flex: "0 0 auto",
  padding: `${space[2]} ${space[3]}`,
});
rule(`${footer} button`, {
  ...bare,
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  flexShrink: 0,
  borderRadius: radius.lg,
  color: color.textMuted,
  transition: `background ${ease}, color ${ease}`,
});
rule(`${footer} button:hover:enabled`, { background: hover, color: color.text });
rule(`${footer} button:focus-visible`, { boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}` });
export const workspace = style({});
rule(workspace, {
  margin: `${space[1]} ${space[2]} 0`,
  padding: space[1],
  borderRadius: radius.xl,
});

export const head = style({});
rule(head, {
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: space[1],
  minHeight: size[10],
  padding: `0 ${space[1]} 0 ${space[0.5]}`,
  borderRadius: radius.lg,
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}`,
});
rule(`${head}:hover`, { background: hover, color: color.text });
rule(`${workspace}[data-active] > ${head}`, {
  color: color.text,
});
rule(`${head}:has(button:focus-visible)`, {
  boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}`,
});

export const fold = style({});
rule(fold, {
  pointerEvents: "none",
  display: "grid",
  placeItems: "center",
  width: size[10],
  height: size[10],
  flex: "0 0 auto",
  color: color.textMuted,
});
rule(`${fold} svg`, {
  transition: `transform ${motion.duration.enter} ${motion.ease.out}`,
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});
rule(`${fold}:is([data-expanded],[aria-expanded=true]) svg`, { transform: "rotate(90deg)" });

export const name = style({});
rule(name, {
  ...bare,
  flex: 1,
  alignSelf: "stretch",
  textAlign: "left",
  paddingInline: space[0.5],
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontWeight: font.weight.semibold,
  fontSize: font.size.sm,
});

export const workspaceIcon = style({
  width: vars.icon.lg,
  height: vars.icon.lg,
  flexShrink: 0,
  color: color.accent,
});
rule(`${head} ${fold}`, { width: size[6.5] });
export const countSlot = style({});
rule(countSlot, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  minWidth: size[8],
  marginRight: space[0.5],
});
export const count = style({});
rule(count, {
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  minWidth: size[4.5],
  height: size[4.5],
  paddingInline: space[1],
  lineHeight: 1,
  borderRadius: radius.full,
  background: tint(color.text, 9),
  color: color.text,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  fontVariantNumeric: "tabular-nums",
});
export const icon = style({});
rule(icon, {
  ...bare,
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  flexShrink: 0,
  color: color.textMuted,
  transition: `background ${ease}, color ${ease}`,
});
rule(`${title} ${icon}`, {
  order: 1,
  background: tint(color.text, 6),
  borderRadius: radius.lg,
  color: color.accent,
});
rule(`${icon}:hover:enabled`, { background: hover, color: color.text });
rule(`${title} ${icon}:hover:enabled`, { background: color.selected });
rule(`${icon}:disabled`, { opacity: 0.35, cursor: "default" });
rule(`${icon}:focus-visible`, { boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}` });

export const chips = style({});
rule(`${workspace}[data-active]:has(> ${chips})`, { background: hover });
rule(chips, {
  display: "flex",
  flexDirection: "column",
  listStyle: "none",
  gap: space[0.5],
  margin: 0,
  padding: `${space[1]} 0 0 ${space[2]}`,
});
const revealRow = keyframes({
  from: { opacity: 0, transform: `translateY(calc(-1 * ${space[1]}))` },
  to: { opacity: 1, transform: "translateY(0)" },
});
export const chip = style({});
rule(chip, {
  animation: `${revealRow} ${motion.duration.enter} ${motion.ease.out} backwards`,
  animationDelay: `calc(${motion.duration.enter} / 6 * min(var(--sidebar-row-order, 0), 5))`,
  "@media": { [responsive.reducedMotion]: { animation: "none" } },
  touchAction: "pan-y pinch-zoom",
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  minHeight: `calc(${size[8]} + 2 * ${space[1]})`,
  padding: space[1],
  borderRadius: radius.lg,
  color: color.textMuted,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
rule(`${chip}[data-worker]`, {
  marginLeft: `calc(${size[8]} + ${space[1]})`,
});
rule(`${chip}[data-worker]::before`, {
  content: '""',
  position: "absolute",
  left: `calc(${size[8]} / -2)`,
  top: `calc(-1 * ${space[1]})`,
  height: `calc(50% + ${space[1]})`,
  width: `calc(${size[8]} / 2)`,
  borderLeft: `${stroke[1]} solid ${color.line}`,
  borderBottom: `${stroke[1]} solid ${color.line}`,
  borderBottomLeftRadius: radius.lg,
});
rule(`${chip}[data-worker]:has(+ [data-worker])::after`, {
  content: '""',
  position: "absolute",
  left: `calc(${size[8]} / -2)`,
  insetBlock: 0,
  width: stroke[1],
  background: color.line,
});
rule(`${chip}:hover`, { background: hover, color: color.text });
rule(`${chip}[data-branch]`, {
  color: color.text,
  background: hover,
});
rule(`${chip}[data-shown]`, {
  color: color.text,
  background: color.selected,
});
rule(`${chip}:has(button:focus-visible)`, {
  boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}`,
});
export const glyph = style({});
rule(`${chip} ${fold}`, { ...bare, pointerEvents: "auto", color: color.textMuted });
rule(`${chip} ${fold}:hover`, { background: hover, color: color.text });
rule(`${chip} ${fold}:focus-visible`, { boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}` });
rule(`${chip} ${glyph}`, {
  display: "grid",
  placeItems: "center",
  width: size[6.5],
  flexShrink: 0,
});
rule(`${chip}:not([data-worker]) > ${glyph}`, {
  width: vars.icon.md,
  marginLeft: `calc((${size[8]} - ${vars.icon.md}) / 2)`,
  marginRight: space[0.5],
});
rule(`${chip} ${fold} + ${glyph}`, { marginLeft: `calc(-1 * ${space[0.5]})` });
globalStyle(`${sidebar}[data-appearance] :is(${glyph}, ${fold}, button[aria-label]) > svg.lucide`, {
  width: vars.icon.lg,
  height: vars.icon.lg,
});
export const chipName = style({});
rule(chipName, {
  ...bare,
  flex: 1,
  textAlign: "left",
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  alignSelf: "stretch",
});
rule(`${chip}[data-shown] ${chipName}`, { fontWeight: font.weight.semibold });
export const close = style({});
rule(close, {
  ...bare,
  flexShrink: 0,
  height: size[8],
  paddingInline: space[2.5],
  borderRadius: radius.lg,
  color: color.text,
  background: tint(color.text, 10),
});
export const remove = style({});
rule(remove, {
  ...bare,
  flexShrink: 0,
  height: size[8],
  paddingInline: space[2.5],
  borderRadius: radius.lg,
  color: color.danger,
  background: tint(color.danger, 15),
});
rule(`${chip} ${fold}`, {
  width: size[8],
  height: size[8],
  flexShrink: 0,
});
rule(`${chip} ${fold}`, { position: "relative" });
rule(`${chip} ${fold}::before`, {
  content: '""',
  position: "absolute",
  inset: `calc(-1 * ${space[1]})`,
});
globalStyle(`${sidebar}[data-appearance] :is(${head}, ${chip}) :is(${glyph}, button[aria-label]) > svg.lucide`, {
  width: vars.icon.md,
  height: vars.icon.md,
});

export const workerLed = style({
  flexShrink: 0,
  width: size[2],
  height: size[2],
  marginInlineStart: space[2],
  marginInlineEnd: `calc((${size[8]} - ${size[2]}) / 2)`,
  borderRadius: radius.full,
  color: mix(color.mint, 70, color.accent),
  background: "currentColor",
  boxShadow: `0 0 0 ${stroke[4]} ${tint("currentColor", 18)}`,
  selectors: {
    "&[data-age=warn]": { color: color.gold },
    "&[data-age=stale]": { color: color.danger },
  },
});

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

export const resizeHandle = style({
  position: "relative",
  zIndex: zIndex.above,
  flex: `0 0 ${size[2]}`,
  width: size[2],
  marginInline: `calc(${size[2]} / -2)`,
  touchAction: "none",
  userSelect: "none",
  "@media": { [responsive.compact]: { display: "none" } },
});
globalStyle(`button.${resizeHandle}${resizeHandle}`, {
  padding: 0,
  marginBlock: 0,
  border: "none",
  borderRadius: 0,
  background: "transparent",
  cursor: "col-resize",
  outline: "none",
});
globalStyle(`${resizeHandle}::before`, {
  content: '""',
  position: "absolute",
  insetBlock: 0,
  left: "50%",
  width: stroke[2],
  transform: "translateX(-50%)",
  background: "transparent",
  transition: `background ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`${resizeHandle}:is(:hover, :focus-visible, [data-resizing])::before`, {
  background: neutral.muted,
});
