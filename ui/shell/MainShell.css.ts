import { globalStyle, style } from "@vanilla-extract/css";
import { pull, resizeHandle } from "./sidebar/Sidebar.css";
import { layout } from "./layout.css";
import { responsive } from "../shared/tokens/responsive";
import { glassSurface } from "../shared/tokens/glass";
import { vars } from "../shared/tokens/theme.css";

const { color, font, radius, contrast, stroke, motion, icon, space, size, zIndex } = vars;

export { layout };
export const scroll = style({
  overflowX: "hidden",
  overflowY: "auto",
  flex: 1,
  minWidth: 0,
  // `style` only: `layout` would trap fixed/z-indexed stage pages inside this stacking context
  // (below `drawerTrigger`) and make `preview`'s off-screen fixed box overflow this scroller.
  contain: "style",
  // What is dragged from here goes over the bottom bar too.
  selectors: { "[data-carrying] &": { overflow: "visible" } },
});
/** Sidebar beside the screens. */
export const panes = style({
  display: "flex",
  flex: 1,
  minHeight: 0,
  position: "relative",
  "@media": {
    [responsive.expanded]: { overflowX: "clip" },
  },
});
/** Right column: optional desktop drag strip above the active screen. */
export const main = style({ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, minHeight: 0 });
/** Screen area under the drag strip; anchors the compact drawer trigger below native controls. */
export const stage = style({ position: "relative", display: "flex", flex: 1, minWidth: 0, minHeight: 0 });
export const shade = style({
  position: "absolute",
  inset: 0,
  zIndex: zIndex.scrim,
  background: "rgb(0 0 0 / .45)",
  touchAction: "none",
  opacity: 0,
  pointerEvents: "none",
  transition: `opacity ${motion.duration.base} ${motion.ease.out}`,
  selectors: {
    "[data-drawer=open] > &": { opacity: 1, pointerEvents: "auto" },
    "[data-pull] > &": { opacity: pull, transition: "none", willChange: "opacity" },
  },
  "@media": { [responsive.expanded]: { display: "none" } },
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
  "@media": { [responsive.expanded]: { display: "none" } },
});
export const sidebarReveal = style({
  position: "absolute",
  top: `calc(${space[3]} + ${space[3]} + var(${triggerInset}, 0px))`,
  left: space[3],
  zIndex: zIndex.above,
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  borderRadius: radius.lg,
  color: color.textMuted,
  ...glassSurface({ alpha: 0.78, blur: vars.glass.blur.md }),
  opacity: 0,
  visibility: "hidden",
  pointerEvents: "none",
  transform: `translateX(calc(-1 * ${space[2]})) scale(0.92)`,
  transition: `opacity ${motion.duration.fast} ${motion.ease.out}, transform ${motion.duration.base} ${motion.ease.out}, background-color ${motion.duration.fast} ${motion.ease.standard}, color ${motion.duration.fast} ${motion.ease.standard}, visibility 0s linear ${motion.duration.base}`,
  selectors: {
    "&[data-desktop]": {
      top: `calc(${space[3]} + ${space[1]} + var(${triggerInset}, 0px))`,
    },
    "&[data-visible]": {
      opacity: 1,
      visibility: "visible",
      pointerEvents: "auto",
      transform: "translateX(0) scale(1)",
      transition: `opacity ${motion.duration.base} ${motion.ease.out} 60ms, transform ${motion.duration.base} ${motion.ease.out} 60ms, background-color ${motion.duration.fast} ${motion.ease.standard}, color ${motion.duration.fast} ${motion.ease.standard}, visibility 0s`,
    },
  },
  "@media": { [responsive.drawer]: { display: "none" } },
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
globalStyle(`:where(${layout} button:hover:enabled)`, { borderColor: color.textMuted });
globalStyle(`:where(${layout} button:disabled)`, { cursor: "default", opacity: 0.4 });
globalStyle(`:where(${layout} button[aria-pressed=true])`, {
  background: color.selected,
  borderColor: color.textMuted,
  color: color.accent,
});
globalStyle(`:where(${layout} :focus-visible:not([data-dropdown],input,textarea))`, {
  outline: `${stroke[1]} solid ${color.accent}`,
  outlineOffset: `calc(-1 * ${stroke[1]})`,
});
globalStyle(`:where(${layout} :is(input,textarea):focus-visible)`, {
  outline: "none",
});
globalStyle(`:where(${layout} *)`, {
  scrollbarColor: `${color.border} transparent`,
  scrollbarWidth: "thin",
});

const scope = `:not([data-raw-controls], [data-raw-controls] *, [role=menu], [role=menu] *, ${resizeHandle})`;
const button = `${layout} button${scope}`;
globalStyle(`:where(${layout} :is(input,textarea)${scope})`, {
  border: `${stroke[1]} solid transparent`,
  borderRadius: radius.xl,
  outline: "none",
});
globalStyle(`:where(${layout} :is(input,textarea)${scope}:focus)`, {
  borderColor: color.border,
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
  color: color.accent,
  background: color.selected,
});
globalStyle(`:where(${layout} button[aria-label] > svg.lucide${scope})`, {
  width: icon.sm,
  height: icon.sm,
});
globalStyle(`${layout} button.${drawerTrigger}`, {
  padding: 0,
  background: "transparent",
});
globalStyle(`${layout} button.${drawerTrigger}[aria-label] > svg.lucide`, {
  width: icon.xl,
  height: icon.xl,
  strokeWidth: 3,
});
globalStyle(`${layout} button.${sidebarReveal}`, {
  padding: 0,
  borderRadius: radius.lg,
});
globalStyle(`${layout} button.${sidebarReveal}:enabled:hover`, {
  backgroundColor: color.hover,
  color: color.text,
});
globalStyle(`${layout} button.${sidebarReveal}[aria-label] > svg.lucide`, {
  width: icon.lg,
  height: icon.lg,
  transform: "rotate(-90deg)",
});

globalStyle(`${layout}[data-contrast]`, {
  vars: {
    [color.text]: contrast.text,
    [color.textMuted]: contrast.textMuted,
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
