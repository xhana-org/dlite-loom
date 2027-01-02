import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { tint } from "../../shared/tokens/color";
import { glassSurface } from "../../shared/tokens/glass";
import { responsive } from "../../shared/tokens/responsive";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, icon, motion, radius, size, space, stroke } = vars;
const { compact, touch } = responsive;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;

export const screen = style({
  display: "flex",
  flexDirection: "column",
  height: "100%",
  minHeight: 0,
  background: color.bg,
});

/** Non-scrolling frame holding the flat top bar above the split list and diff panes. */
export const body = style({
  position: "relative",
  flex: 1,
  minHeight: 0,
  overflow: "hidden",
  display: "flex",
  flexDirection: "column",
  paddingInline: space[4],
  "@media": { [compact]: { paddingInline: 0 } },
});

export const headerWrap = style({
  position: "relative",
  flex: "none",
});

/** Anchored overlay directly below the branch selector — never shifts the stack below. */
export const noticeOverlay = style({
  position: "absolute",
  top: "100%",
  left: space[3],
  zIndex: vars.zIndex.popover,
  marginTop: space[1.5],
  width: "max-content",
  maxWidth: `min(${vars.container.sm}, calc(100% - ${space[6]}))`,
  pointerEvents: "none",
  "@media": {
    [compact]: {
      left: space[2.5],
      right: space[2.5],
      width: "auto",
      maxWidth: "none",
    },
  },
});

/** Flat header strip pinned above the split list/diff stage. */
export const header = style({
  flex: "none",
  zIndex: vars.zIndex.raised,
  display: "grid",
  gap: space[2],
  padding: `${space[2]} ${space[3]}`,
  borderBottom: `${stroke[1]} solid ${color.border}`,
  background: color.bg,
  "@media": { [compact]: { padding: `${space[2.5]} ${space[2.5]} ${space[2]}` } },
});

/** Branch picker, flat commit bar, and tools in one clean strip. */
export const bar = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minWidth: 0,
  minHeight: size[9],
  fontSize: font.size.sm,
  "@media": {
    [responsive.expanded]: {
      transition: `padding-inline-start ${motion.duration.base} ${motion.ease.out}`,
      selectors: {
        // Make room for the floating sidebar reveal button (size[8] at left space[3]) on the same row.
        "[data-sidebar=collapsed] &": {
          paddingInlineStart: `calc(${size[8]} + ${space[2]} - ${space[4]})`,
        },
      },
    },
    [responsive.medium]: {
      minHeight: size[12],
      // Align with the floating drawer trigger (size[12] at left space[2.5]) when sidebar is collapsed.
      paddingInlineStart: `calc(${size[12]} - ${space[2]})`,
    },
    [compact]: {
      minHeight: size[12],
      gap: space[1.5],
      // Align with the floating mobile drawer trigger (size[12] at top/left space[2.5]).
      paddingInlineStart: `calc(${size[12]} + ${space[1]})`,
    },
  },
});
globalStyle(`${bar} svg.lucide`, {
  width: icon.md,
  height: icon.md,
  flex: "none",
  "@media": { [compact]: { width: icon.lg, height: icon.lg } },
});

// The branch picker reads as flat inline chrome.
export const branch = style({});
globalStyle(`${bar} :is(select, button)${branch}[data-dropdown]`, {
  flex: "0 1 auto",
  minWidth: 0,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  height: size[9],
  minHeight: size[9],
  paddingBlock: 0,
  borderRadius: radius.full,
  "@media": {
    [touch]: { fontSize: font.size.sm, height: size[9], minHeight: size[9] },
    [compact]: { fontSize: font.size.base, height: size[10], minHeight: size[10] },
  },
});

export const sync = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[1.5],
  height: size[5.5],
  padding: `0 ${space[2]}`,
  borderRadius: radius.full,
  background: tint(color.text, 7),
  color: color.textMuted,
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
  flex: "none",
});

/** Borderless capsule commit input + pill Commit button. */
export const commit = style({
  flex: "1 1 14em",
  display: "flex",
  alignItems: "center",
  gap: space[1],
  minWidth: 0,
  height: size[9],
  padding: space[1],
  border: "none",
  borderRadius: radius.full,
  background: color.surface,
  transition: `background ${ease}`,
  selectors: {
    "&:focus-within": { background: color.raised },
  },
  "@media": {
    [compact]: {
      flex: "1 1 auto",
      height: size[12],
      pointerEvents: "auto",
      ...glassSurface(),
    },
  },
});

export const modeToggle = style({});
globalStyle(`button.${modeToggle}${modeToggle}`, {
  display: "grid",
  placeItems: "center",
  flex: "none",
  alignSelf: "stretch",
  width: "auto",
  height: "auto",
  aspectRatio: "1 / 1",
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  touchAction: "manipulation",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`button.${modeToggle}${modeToggle}:hover:enabled`, { background: color.hover, color: color.text });
globalStyle(`button.${modeToggle}${modeToggle}[aria-pressed=true]`, { background: tint(color.accent, 16), color: color.accent });
globalStyle(`button.${modeToggle}${modeToggle}:disabled`, { opacity: 0.35, cursor: "default" });
globalStyle(`button.${modeToggle}${modeToggle} > svg.lucide`, {
  width: icon.md,
  height: icon.md,
  "@media": { [compact]: { width: icon.xl, height: icon.xl } },
});

export const mobileCommitBar = style({
  position: "absolute",
  insetInline: 0,
  bottom: 0,
  zIndex: vars.zIndex.above,
  display: "flex",
  alignItems: "center",
  padding: `${space[2]} ${space[3]} ${space[2.5]}`,
  borderTop: "none",
  background: "transparent",
  pointerEvents: "none",
});

export const message = style({});
globalStyle(`input.${message}${message}`, {
  flex: 1,
  minWidth: 0,
  height: "100%",
  padding: `0 ${space[1]} 0 ${space[1.5]}`,
  border: "none",
  borderRadius: 0,
  background: "transparent",
  color: color.text,
  fontSize: font.size.sm,
  outline: "none",
  "@media": { [touch]: { fontSize: `max(16px, ${font.size.sm})` } },
});
globalStyle(`input.${message}${message}::placeholder`, { color: color.textMuted });

export const commitButton = style({});
globalStyle(`button.${commitButton}${commitButton}`, {
  flex: "none",
  alignSelf: "stretch",
  padding: `0 ${space[3.5]}`,
  border: "none",
  borderRadius: radius.full,
  background: color.accent,
  color: color.onAccent,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  cursor: "pointer",
  transition: `filter ${ease}, background ${ease}, color ${ease}`,
  "@media": { [compact]: { padding: `0 ${space[4]}`, fontSize: font.size.sm } },
});
globalStyle(`button.${commitButton}${commitButton}:enabled:hover`, { filter: "brightness(1.08)" });
globalStyle(`button.${commitButton}${commitButton}:disabled`, {
  background: tint(color.text, 7),
  color: color.textMuted,
  cursor: "default",
});

/** Flat icon actions at the bar's end. */
export const tools = style({
  display: "flex",
  alignItems: "center",
  gap: space[1],
  marginInlineStart: "auto",
  flex: "none",
});

export const tool = style({});
globalStyle(`button.${tool}${tool}`, {
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  cursor: "pointer",
  flex: "none",
  transition: `background ${ease}, color ${ease}`,
  "@media": { [compact]: { width: size[10], height: size[10] } },
});
globalStyle(`button.${tool}${tool}:hover:enabled`, { background: color.hover, color: color.text });
globalStyle(`button.${tool}${tool}[aria-pressed=true]`, { background: tint(color.accent, 14), color: color.accent });
globalStyle(`button.${tool}${tool}:disabled`, { opacity: 0.35, cursor: "default" });
globalStyle(`${tool} svg.lucide`, {
  width: icon.md,
  height: icon.md,
  "@media": { [compact]: { width: icon.lg, height: icon.lg } },
});
export const refreshTool = style({});
globalStyle(`button.${tool}.${refreshTool}`, { "@media": { [compact]: { display: "none" } } });

const spin = keyframes({ to: { transform: "rotate(360deg)" } });
export const spinning = style({
  animation: `${spin} 0.9s linear infinite`,
  "@media": { [responsive.reducedMotion]: { animation: "none" } },
});

/** Flat new-branch row below the main bar. */
export const create = style({
  display: "flex",
  alignItems: "center",
  gap: space[1.5],
  minWidth: 0,
  paddingTop: space[2],
  borderTop: `${stroke[1]} solid ${color.border}`,
  fontSize: font.size.sm,
  "@media": { [compact]: { flexWrap: "wrap" } },
});
export const name = style({});
globalStyle(`input.${name}${name}`, {
  flex: "1 1 10em",
  minWidth: 0,
  height: size[8],
  padding: `0 ${space[3.5]}`,
  border: "none",
  borderRadius: radius.full,
  background: color.surface,
  color: color.text,
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  outline: "none",
  transition: `background ${ease}`,
  "@media": { [touch]: { fontSize: `max(16px, ${font.size.sm})` } },
});
globalStyle(`input.${name}${name}:focus`, { background: color.raised });
globalStyle(`${create} :is(select, button)[data-dropdown]`, {
  flex: "0 1 auto",
  color: color.textMuted,
});
export const confirm = style({});
globalStyle(`button.${confirm}${confirm}`, {
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: color.accent,
  color: color.onAccent,
  cursor: "pointer",
  flex: "none",
});
globalStyle(`button.${confirm}${confirm}:disabled`, { opacity: 0.35, cursor: "default" });
globalStyle(`${confirm} svg.lucide`, { width: icon.md, height: icon.md });

export const notice = style({
  margin: `${space[2]} ${space[3]} 0`,
  padding: `${space[1.5]} ${space[2.5]}`,
  border: `${stroke[1]} solid ${tint(color.danger, 50)}`,
  borderRadius: radius.md,
  color: color.danger,
  whiteSpace: "pre-wrap",
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  display: "flex",
  alignItems: "center",
  gap: space[2],
});
export const empty = style({ color: color.textMuted, padding: space[3], textAlign: "center", marginBlock: "auto" });
export const problem = style({ flex: 1 });

export const stackWrap = style({
  flex: "1 1 0",
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  selectors: {
    "&[hidden]": { display: "none" },
  },
});

export const terminalPane = style({
  flex: "1 1 0",
  minWidth: 0,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  background: color.bg,
  paddingInline: space[3],
  paddingTop: space[2],
  "@media": {
    [compact]: {
      paddingInline: space[2.5],
      paddingBottom: `calc(${size[12]} + ${space[8]})`,
    },
  },
});

export { terminalFontVar, terminalLineVar } from "../session/Session.css";

export const terminalOutput = style({
  position: "relative",
  flex: "1 1 0",
  minWidth: 0,
  minHeight: 0,
  overflow: "clip",
});
