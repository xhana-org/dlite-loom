import { globalStyle, style } from "@vanilla-extract/css";
import { pull, resizeHandle } from "./sidebar/Sidebar.css";
import { layout } from "./layout.css";
import { responsive } from "../shared/tokens/responsive";
import { panelColors, vars } from "../shared/tokens/theme.css";
import { nav } from "./titleBar/TitleBar.css";
import { tint } from "../shared/tokens/color";

const { color, font, radius, contrast, stroke, motion, icon, space, size, shadow, zIndex } = vars;

export { layout };
export const scroll = style({ overflow: "auto", flex: 1, minWidth: 0 });
/** Sidebar beside the screens. */
export const panes = style({ display: "flex", flex: 1, minHeight: 0, position: "relative" });
export const shade = style({
  position: "absolute",
  inset: 0,
  zIndex: zIndex.scrim,
  background: "rgb(0 0 0 / .45)",
  touchAction: "none",
  transition: `opacity ${motion.duration.base} ${motion.ease.out}`,
  selectors: { "[data-pull] > &": { opacity: pull, transition: "none" } },
  "@media": { [responsive.mediumUp]: { display: "none" } },
});
/** How far the pane pinned above the chat pushes the drawer button down, set from the stage (MainShell.tsx). */
export const triggerInset = "--trigger-inset";
export const drawerTrigger = style({
  position: "absolute",
  top: `calc(${space[2.5]} + var(${triggerInset}, 0px))`,
  left: space[2.5],
  zIndex: zIndex.above,
  display: "grid",
  placeItems: "center",
  width: size[12],
  height: size[12],
  color: color.text,
  vars: panelColors,
  "@media": { [responsive.mediumUp]: { display: "none" } },
});
export const noTab = style({
  height: "100%",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: space[2],
  color: color.textMuted,
});
export const sessionPane = style({
  vars: panelColors,
  background: color.bg,
  color: color.text,
  height: "100%",
});
// 전역 기본 컨트롤 스타일은 :where()로 명시도를 0으로 유지해 컴포넌트 자체 스타일이 우회 없이 우선하도록 한다.
globalStyle(
  `:where(${layout} :is(button,input,select,textarea):not([data-dropdown]))`,
  {
    font: "inherit",
    color: color.text,
    background: color.bg,
    border: `${stroke[1]} solid ${color.border}`,
    padding: space[2],
    borderRadius: radius.sm,
    minWidth: 0,
  },
);
globalStyle(`:where(${layout} button)`, {
  background: color.raised,
  cursor: "pointer",
  fontSize: font.size.xs,
  whiteSpace: "nowrap",
});
globalStyle(`:where(${layout} button:hover:enabled)`, { borderColor: color.line });
globalStyle(`:where(${layout} button:disabled)`, { cursor: "default", opacity: 0.4 });
globalStyle(`:where(${layout} button[aria-pressed=true])`, {
  background: color.selected,
  borderColor: color.line,
  color: color.accent,
});
globalStyle(`:where(${layout} :focus-visible:not([data-dropdown],input,textarea))`, {
  outline: `${stroke[1]} solid ${color.line}`,
  outlineOffset: `calc(-1 * ${stroke[1]})`,
});
globalStyle(`:where(${layout} :is(input,textarea):focus-visible)`, {
  outline: "none",
});
globalStyle(`:where(${layout} *)`, {
  scrollbarColor: `${color.border} transparent`,
  scrollbarWidth: "thin",
});

globalStyle(
  `${nav}, [data-appearance], ${layout} dialog, ${layout} [role=tooltip], ${layout} > footer`,
  { vars: panelColors },
);
globalStyle(nav, { color: color.text });

const scope = `:not([data-raw-controls], [data-raw-controls] *, [role=menu], [role=menu] *, ${resizeHandle})`;
const button = `${layout} button${scope}`;
globalStyle(`:where(${layout} :is(input,textarea)${scope})`, {
  border: `${stroke[1]} solid transparent`,
  borderRadius: radius.xl,
  outline: "none",
});
globalStyle(`:where(${layout} :is(input,textarea)${scope}:focus)`, {
  borderColor: color.line,
  outline: "none",
});
globalStyle(`:where(${layout} input[type=checkbox]${scope})`, {
  margin: 0,
  padding: 0,
  width: icon.lg,
  height: icon.lg,
  flexShrink: 0,
  cursor: "pointer",
  verticalAlign: "middle",
});
globalStyle(`:where(${button})`, {
  border: 0,
  borderRadius: radius.full,
  fontWeight: font.weight.medium,
  padding: `${space[1.5]} ${space[2.5]}`,
  transitionProperty: "background-color, color",
  transitionDuration: motion.duration.fast,
  transitionTimingFunction: motion.ease.standard,
});
globalStyle(`:where(${button} > svg.lucide)`, {
  width: icon.md,
  height: icon.md,
  verticalAlign: "middle",
  pointerEvents: "none",
  flexShrink: 0,
});
globalStyle(`:where(${button}:enabled:hover)`, { backgroundColor: color.hover });
globalStyle(`:where(${button}[aria-pressed=true])`, {
  color: color.focus,
  background: color.active,
});
globalStyle(`:where(${layout} button[aria-label] > svg.lucide${scope})`, {
  width: icon.sm,
  height: icon.sm,
});
globalStyle(`${layout} button.${drawerTrigger}`, {
  padding: 0,
  background: tint(color.surface, 95),
  boxShadow: shadow.float,
});
// Inset in a screen's own top bar (Git): the bar is its backdrop, so it draws no fill or shadow of its own.
globalStyle(`${layout} button.${drawerTrigger}[data-inset]`, {
  background: "transparent",
  boxShadow: "none",
});
globalStyle(`${layout} button.${drawerTrigger}[aria-label] > svg.lucide`, {
  width: icon.lg,
  height: icon.lg,
  strokeWidth: 3,
});

const controls =
  ":is([data-appearance],button,input,textarea,select,label,small,dialog,nav,header,footer,[role=status],[role=tooltip])";
globalStyle(`${layout}[data-contrast] ${controls}${scope}`, {
  vars: {
    [color.text]: contrast.text,
    [color.textMuted]: contrast.muted,
    [color.line]: contrast.line,
    [color.focus]: contrast.focus,
  },
});

const still = {
  transition: "none !important",
  animation: "none !important",
} as const;
for (const suffix of ["", "::before", "::after"]) {
  globalStyle(`${layout}[data-reduce] *${suffix}`, still);
  globalStyle(`${layout} *${suffix}`, {
    "@media": { [responsive.reducedMotion]: still },
  });
}
