import { createGlobalVar, globalStyle, keyframes, style, type GlobalStyleRule } from "@vanilla-extract/css";
import { mix, tint } from "../../shared/tokens/color";
import { responsive } from "../../shared/tokens/responsive";
import { neutral, vars } from "../../shared/tokens/theme.css";

const { color, font, palette, radius, layout, stroke, space, size, motion, zIndex, container } = vars;

const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const rowHeight = `calc((${size[9]} + ${size[10]}) / 2)`;
/** The width the user dragged the sidebar to, as a factor; not inherited, so a drag restyles the sidebar box only. */
const scale = createGlobalVar("sidebar-scale", { syntax: "<number>", inherits: false, initialValue: "1" });
/** How far a finger holds the compact drawer out, 0–1; written on the drawer and the shade, each reading its own. */
export const pull = createGlobalVar("pull", { syntax: "<number>", inherits: false, initialValue: "0" });

/** 사이드바 주요 배경색 토큰 (색상 수정 시 여기만 바꾸면 됩니다) */
const surface = {
  sidebar: mix(color.surface, 35, color.bg),
  hover: tint(color.text, 5),
  workspaceOpen: color.surface,                 // 펼쳐진 워크스페이스 박스 배경 (사이드바보다 한 톤 업)
  selectedRow: tint(color.text, 5),             // 현재 선택된 탭/워커 배경
  branchRow: tint(color.text, 3),               // 접힌 에이전트 안에 선택된 워커가 있을 때 배경
};

export const sidebar = style({
  position: "relative",
  zIndex: zIndex.raised,
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  overflow: "hidden",
  width: `calc(${layout.sidebar} * ${scale})`,
  flex: `0 0 calc(${layout.sidebar} * ${scale})`,
  background: surface.sidebar,
  boxShadow: "0px 0 0 rgb(0 0 0 / .8), 2px 0 4px rgb(0 0 0 / .025), 5px 0 8px rgb(0 0 0 / .18)",
  fontSize: font.size.xs,
  userSelect: "none",
  "@media": {
    [responsive.expanded]: {
      marginLeft: 0,
      opacity: 1,
      visibility: "visible",
      willChange: "margin-left, opacity",
      transition: `margin-left ${motion.duration.base} ${motion.ease.out}, opacity ${motion.duration.base} ${motion.ease.out}, box-shadow ${motion.duration.base} ${motion.ease.out}, visibility 0s`,
      selectors: {
        "[data-sidebar=collapsed] &": {
          marginLeft: `calc(-1 * ${layout.sidebar} * ${scale})`,
          opacity: 0,
          boxShadow: "none",
          pointerEvents: "none",
          visibility: "hidden",
          transition: `margin-left ${motion.duration.base} ${motion.ease.out}, opacity ${motion.duration.base} ${motion.ease.out}, box-shadow ${motion.duration.base} ${motion.ease.out}, visibility 0s linear ${motion.duration.base}`,
        },
      },
    },
    [responsive.drawer]: {
      position: "absolute",
      insetBlock: 0,
      left: 0,
      zIndex: zIndex.drawer,
      width: `min(86vw, ${container.sm})`,
      contain: "layout style paint",
      touchAction: "pan-y pinch-zoom",
      visibility: "hidden",
      transform: "translateX(-100%)",
      pointerEvents: "none",
      transition: `transform ${motion.duration.base} ${motion.ease.out}, visibility 0s linear ${motion.duration.base}`,
      selectors: {
        "[data-drawer=open] &": {
          visibility: "visible",
          transform: "translateX(0)",
          pointerEvents: "auto",
          transition: `transform ${motion.duration.base} ${motion.ease.out}, visibility 0s`,
        },
        "[data-pull] &": {
          visibility: "visible",
          transform: `translateX(calc((${pull} - 1) * 100%))`,
          pointerEvents: "auto",
          transition: "none",
          willChange: "transform",
        },
      },
    },
  },
});

/** MainShell의 전역 button 스타일을 이기기 위한 버튼 리셋 헬퍼 */
const bareButton: GlobalStyleRule = {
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
const buttonRule = (selector: string, props: GlobalStyleRule) =>
  globalStyle(`${sidebar} ${selector}`, props);

globalStyle(`${sidebar}${sidebar} :focus-visible`, { outline: "none" });

// ── 상단 헤더 / 하단 푸터 ─────────────────────────────────────────

/** Background watermark clipped into the top-right header corner; paths accept clicks for the Popcat easter egg. */
export const logoMark = style({
  position: "absolute",
  top: `calc(${space[12]} * -1.5)`,
  right: `calc(${space[12]} * -1.1)`,
  zIndex: 0,
  width: `calc(${size[12]} * 4.2)`,
  height: `calc(${size[12]} * 4.2)`,
  fill: color.text,
  opacity: 0.03,
  pointerEvents: "none",
  userSelect: "none",
});
globalStyle(`${logoMark} path`, {
  pointerEvents: "visiblePainted",
});

/** Top drag strip aligned with the main title bar (and reserving macOS traffic-light space). */
export const windowTop = style({
  position: "relative",
  zIndex: zIndex.above,
  height: "36px",
  flexShrink: 0,
  selectors: {
    "&[data-native-controls]": { height: "40px" },
  },
});

export const navRow = style({
  position: "relative",
  zIndex: 1,
  display: "flex",
  alignItems: "center",
  gap: space[1],
  flex: "0 0 auto",
  minHeight: `calc(${size[9]} + ${space[2]} * 2)`,
  padding: `${space[2]} ${space[3]}`,
});

export const collapseBtn = style({});
buttonRule(`${navRow} > button.${collapseBtn}`, {
  ...bareButton,
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  flexShrink: 0,
  borderRadius: radius.lg,
  color: color.textMuted,
  transition: `background ${ease}, color ${ease}`,
  "@media": { [responsive.drawer]: { display: "none" } },
});
buttonRule(`${navRow} > button.${collapseBtn}:hover:enabled`, { background: surface.hover, color: color.text });
buttonRule(`${navRow} > button.${collapseBtn}:focus-visible`, { boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}` });
globalStyle(`${sidebar}[data-appearance] ${navRow} > button.${collapseBtn} > svg.lucide`, {
  width: vars.icon.lg,
  height: vars.icon.lg,
  transform: "rotate(-90deg)",
});

export const title = style({
  position: "relative",
  zIndex: 1,
  display: "flex",
  alignItems: "center",
  gap: space[2],
  flex: "0 0 auto",
  marginInline: space[3],
  padding: `${space[3]} 0 ${space[2]}`,
  selectors: {
    "&::after": {
      content: '""',
      flex: 1,
      height: stroke[1],
      background: color.border,
    },
  },
});
globalStyle(`${title} h2`, {
  flex: "0 1 auto",
  minWidth: 0,
  margin: 0,
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
});

export const list = style({
  position: "relative",
  zIndex: 1,
  listStyle: "none",
  margin: 0,
  padding: `0 0 calc(${size[8]} + ${space[6]})`,
  overflowY: "auto",
  flex: 1,
  minHeight: 0,
  scrollbarWidth: "none",
});
globalStyle(`${list}::-webkit-scrollbar`, { display: "none" });

export const footer = style({
  position: "absolute",
  insetInline: 0,
  bottom: 0,
  zIndex: zIndex.raised,
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: space[1],
  padding: `${space[12]} ${space[3]} ${space[2]}`,
  background: `linear-gradient(to bottom, transparent 0%, ${tint(surface.sidebar, 80)} 38%, ${surface.sidebar} 58%, ${surface.sidebar} 100%)`,
  pointerEvents: "none",
  "@media": {
    // In the drawer the screen pager comes last, nearest the middle of the screen.
    [responsive.drawer]: { flexDirection: "row-reverse" },
  },
  selectors: {
    "&[data-plain]": {
      paddingTop: space[2],
      background: "transparent",
    },
  },
});
globalStyle(`${footer} > *`, {
  pointerEvents: "auto",
});
buttonRule(`${footer} > button`, {
  ...bareButton,
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  flexShrink: 0,
  borderRadius: radius.lg,
  color: color.textMuted,
  transition: `background ${ease}, color ${ease}`,
  "@media": {
    [responsive.touch]: { width: size[9], height: size[9] },
    [responsive.compact]: { width: size[9], height: size[9] },
  },
});
buttonRule(`${footer} > button:hover:enabled`, { background: surface.hover, color: color.text });
buttonRule(`${footer} > button:focus-visible`, { boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}` });

// ── 워크스페이스 박스 & 자식 리스트 ───────────────────────────────

export const children = style({
  display: "flex",
  flexDirection: "column",
  listStyle: "none",
  gap: space[0.5],
  margin: 0,
  // 헤더와 첫 탭 사이도 탭끼리의 간격과 같게.
  padding: `${space[0.5]} 0 0 0`,
});

const cornerMask = {
  maskImage: "linear-gradient(#000, #000)",
  WebkitMaskImage: "linear-gradient(#000, #000)",
  maskRepeat: "no-repeat",
  WebkitMaskRepeat: "no-repeat",
  maskSize: "28px 20px",
  WebkitMaskSize: "28px 20px",
} as const;

const workspaceGap = space[3];

export const workspace = style({
  position: "relative",
  margin: `0 ${space[2]} 0`,
  padding: space[1],
  borderRadius: 0,
  selectors: {
    [`&[data-active]:has(> ${children})`]: {
      background: `linear-gradient(160deg, ${tint(color.accent, 5)} 0%, transparent 55%, ${tint(vars.markdown.strong, 4)} 100%)`,
    },
    [`&[data-active]:has(> ${children})::before`]: {
      content: '""',
      position: "absolute",
      inset: 0,
      borderRadius: 0,
      border: `2px solid ${tint(color.accent, 40)}`,
      pointerEvents: "none",
      ...cornerMask,
      maskPosition: "top left",
      WebkitMaskPosition: "top left",
    },
    [`&[data-active]:has(> ${children})::after`]: {
      content: '""',
      position: "absolute",
      inset: 0,
      borderRadius: 0,
      border: `2px solid ${tint(vars.markdown.strong, 40)}`,
      pointerEvents: "none",
      ...cornerMask,
      maskPosition: "bottom right",
      WebkitMaskPosition: "bottom right",
    },
    [`& + &`]: { marginTop: workspaceGap },
  },
});

// 워크스페이스 사이 구분선: 벌어진 간격 한가운데, 양끝이 흐려지는 가로줄.
globalStyle(`${workspace} + ${workspace} > [data-kind=workspace]::before`, {
  content: '""',
  position: "absolute",
  insetInline: space[3],
  top: `calc(-1 * (${space[1]} + ${workspaceGap} / 2 + ${stroke[1]} / 2))`,
  height: stroke[1],
  background: `linear-gradient(to right, transparent, ${color.border} 20%, ${color.border} 80%, transparent)`,
  pointerEvents: "none",
});

// ── 공통 행 (워크스페이스 헤더 / 탭 / 워커 모두 공유) ──────────────

const revealRow = keyframes({
  from: { opacity: 0, transform: `translateY(calc(-1 * ${space[1]}))` },
  to: { opacity: 1, transform: "translateY(0)" },
});

export const row = style({
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  minHeight: rowHeight,
  padding: `0 ${space[1.5]}`,
  borderRadius: 0,
  color: color.textMuted,
  cursor: "pointer",
  touchAction: "pan-y pinch-zoom",
  transition: `background ${ease}, color ${ease}`,
  selectors: {
    "&:hover": { color: color.text },
    "&:has(button:focus-visible)": { boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}` },

    // 상태별 강조
    "&[data-active]": { color: color.text },
    "&[data-branch]": { color: color.text, background: surface.branchRow },
    "&[data-shown]": { color: color.text, background: surface.selectedRow },

    // 워크스페이스 헤더
    "&[data-kind=workspace]": {
      gap: space[1],
      paddingLeft: space[1.5],
    },

    // 탭 & 워커 등장 애니메이션
    "&[data-kind=tab], &[data-kind=worker]": {
      animation: `${revealRow} ${motion.duration.enter} ${motion.ease.out} backwards`,
      animationDelay: `calc(${motion.duration.enter} / 6 * min(var(--sidebar-row-order, 0), 5))`,
    },

    // 워커 들여쓰기 & 트리 연결선
    "&[data-kind=worker]": {
      marginLeft: size[5.5],
    },
    "&[data-kind=worker]::before": {
      content: '""',
      position: "absolute",
      left: `calc(${space[1.5]} - ${size[5.5]} / 2)`,
      top: `calc(-1 * ${space[1]})`,
      height: `calc(50% + ${space[1]})`,
      width: `calc(${size[5.5]} / 2 - ${space[0.5]})`,
      borderLeft: `${stroke[1]} solid ${color.border}`,
      borderBottom: `${stroke[1]} solid ${color.border}`,
    },
    "&[data-kind=worker]:has(+ [data-kind=worker])::after": {
      content: '""',
      position: "absolute",
      left: `calc(${space[1.5]} - ${size[5.5]} / 2)`,
      insetBlock: 0,
      width: stroke[1],
      background: color.border,
    },
  },
  "@media": {
    [responsive.reducedMotion]: { animation: "none" },
  },
});

// ── 행 내부 슬롯 (접기 화살표 / 아이콘 / 라벨 / 우측 액션) ─────────

export const fold = style({
  position: "relative",
  display: "grid",
  placeItems: "center",
  width: size[5.5],
  height: size[6.5],
  flexShrink: 0,
  color: color.textMuted,
  pointerEvents: "none",
  selectors: {
    [`${row}[data-kind=workspace] &`]: { width: size[5.5], height: rowHeight },
  },
});
buttonRule(`button.${fold}`, {
  ...bareButton,
  pointerEvents: "auto",
  color: color.textMuted,
});
buttonRule(`button.${fold}:hover`, { background: surface.hover, color: color.text });
buttonRule(`button.${fold}:focus-visible`, { boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}` });
globalStyle(`button.${fold}::before`, {
  content: '""',
  position: "absolute",
  inset: `calc(-1 * ${space[1]})`,
});
globalStyle(`${fold} svg`, {
  transition: `transform ${motion.duration.enter} ${motion.ease.out}`,
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});
globalStyle(`${fold}:is([data-expanded],[aria-expanded=true]) svg`, {
  transform: "rotate(90deg)",
});

export const glyph = style({
  position: "relative",
  zIndex: 1,
  display: "grid",
  placeItems: "center",
  alignSelf: "stretch",
  width: size[5.5],
  fontSize: vars.icon.md,
  flexShrink: 0,
  pointerEvents: "auto",
  selectors: {
    [`${row}[data-kind=workspace] &`]: { width: "auto", color: color.accent },
  },
});

export const labelClip = style({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  overflow: "clip",
  lineHeight: 1.5,
});
// Keep the hover target at the title's original width while the text slides away.
export const labelHit = style({
  gridArea: "1 / 1",
  justifySelf: "stretch",
  maxWidth: "100%",
  minWidth: 0,
  overflow: "clip",
  "@media": { [responsive.finePointer]: { justifySelf: "start" } },
});
export const labelText = style({
  display: "block",
  overflow: "hidden",
  textOverflow: "ellipsis",
  transition: `transform ${motion.duration.enter} ${motion.ease.out}`,
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});
export const roleText = style([labelText, {
  gridArea: "1 / 1",
  pointerEvents: "none",
}]);
globalStyle(`${labelClip}:not([data-preview], [data-sliding]) > ${roleText}`, {
  transform: "translateX(-100%)",
  "@media": { [responsive.finePointer]: { transform: "translateY(-100%)" } },
});
globalStyle(`${labelClip}[data-preview]:not([data-sliding]) ${labelHit} > ${labelText}`, {
  transform: "translateX(100%)",
  "@media": { [responsive.finePointer]: { transform: "translateY(100%)" } },
});
globalStyle(`${labelClip}[data-sliding] > ${labelHit}`, { justifySelf: "stretch" });
globalStyle(`${labelClip}[data-sliding] ${labelHit} > ${labelText}`, {
  transform: "translateX(var(--sidebar-role-drag))",
  transition: "none",
});
globalStyle(`${labelClip}[data-sliding] > ${roleText}`, {
  transform: "translateX(calc(var(--sidebar-role-drag) - 100%))",
  transition: "none",
});

export const label = style({});
buttonRule(label, {
  ...bareButton,
  flex: 1,
  alignSelf: "stretch",
  textAlign: "left",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
});
buttonRule(`${row}[data-kind=workspace] ${label}`, {
  paddingInline: space[0.5],
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
});
buttonRule(`${row}[data-shown] ${label}`, {
  fontWeight: font.weight.semibold,
});

export const icon = style({});
buttonRule(icon, {
  ...bareButton,
  display: "grid",
  placeItems: "center",
  width: size[8],
  height: size[8],
  flexShrink: 0,
  color: color.textMuted,
  transition: `background ${ease}, color ${ease}`,
});
buttonRule(`${icon}:hover:enabled`, { background: surface.hover, color: color.text });
buttonRule(`${icon}[aria-pressed=true]`, { background: tint(color.accent, 14), color: color.accent });
buttonRule(`${icon}[aria-pressed=true]:hover:enabled`, { background: tint(color.accent, 22), color: color.accent });
buttonRule(`${icon}:disabled`, { opacity: 0.35, cursor: "default" });
buttonRule(`${icon}:focus-visible`, { boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}` });
buttonRule(`${title} ${icon}`, {
  order: 1,
  background: tint(color.text, 6),
  borderRadius: radius.xs,
  color: color.accent,
});
buttonRule(`${title} ${icon}:hover:enabled`, { background: color.selected });

/** 아이콘 크기 통일: 헤더/푸터·워크스페이스 아이콘은 lg, 행 내부 아이콘은 md */
globalStyle(`${sidebar}[data-appearance] ${title} button[aria-label] > svg.lucide`, {
  width: vars.icon.lg,
  height: vars.icon.lg,
});
globalStyle(`${sidebar}[data-appearance] ${footer} > button[aria-label] > svg.lucide`, {
  width: vars.icon.lg,
  height: vars.icon.lg,
});
globalStyle(`${sidebar}[data-appearance] ${row}[data-kind=workspace] > ${glyph} > svg.lucide`, {
  width: vars.icon.lg,
  height: vars.icon.lg,
});
globalStyle(`${sidebar}[data-appearance] ${row} :is(${fold}, button[aria-label]) > svg.lucide`, {
  width: vars.icon.md,
  height: vars.icon.md,
});
globalStyle(`${sidebar}[data-appearance] ${row}:not([data-kind=workspace]) ${glyph} > svg.lucide`, {
  width: vars.icon.md,
  height: vars.icon.md,
});

// ── 뱃지 / 상태 점 / LED / 스와이프 액션 ─────────────────────────

export const countSlot = style({
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  minWidth: size[8],
  marginRight: space[0.5],
});

export const count = style({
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

export const workerLed = style({
  flexShrink: 0,
  width: size[2],
  height: size[2],
  marginInlineStart: space[2],
  marginInlineEnd: `calc((${size[8]} - ${size[2]}) / 2)`,
  borderRadius: radius.full,
  color: mix(palette.mint, 70, color.accent),
  background: "currentColor",
  boxShadow: `0 0 0 ${stroke[4]} ${tint("currentColor", 18)}`,
  selectors: {
    "&[data-age=warn]": { color: color.warning },
    "&[data-age=stale]": { color: color.danger },
  },
});

const pulse = keyframes({
  "0%, 100%": { opacity: 1 },
  "50%": { opacity: 0.35 },
});

export const dot = style({
  width: size[1.5],
  height: size[1.5],
  borderRadius: "50%",
  flex: "0 0 auto",
  marginRight: space[1],
  background: color.textMuted,
  selectors: {
    "&[data-state=busy]": {
      background: color.accent,
      animation: `${pulse} ${motion.duration.loop} ${motion.ease.inOut} infinite`,
    },
    "&[data-state=choice]": { background: color.warning },
    "&[data-state=done]": { background: color.accent },
  },
  "@media": {
    [responsive.reducedMotion]: { animation: "none" },
  },
});

// Clip inside the row so the worker tree lines stay visible outside it.
export const swipeClip = style({
  flex: 1,
  minWidth: 0,
  alignSelf: "stretch",
  overflow: "clip",
});

export const swipeTrack = style({
  display: "flex",
  minHeight: rowHeight,
});

export const rowContent = style({
  display: "flex",
  alignItems: "center",
  gap: space[0.5],
  width: "100%",
  minWidth: "100%",
  overflow: "clip",
  transition: `min-width ${motion.duration.base} ${motion.ease.out}`,
  selectors: {
    [`${swipeTrack}[data-open] > &`]: { minWidth: "calc(100% - var(--actions-width, 100%))" },
    [`${swipeTrack}[data-swiping] > &`]: { minWidth: "calc(100% - var(--row-offset))", transition: "none" },
  },
  "@media": {
    [responsive.reducedMotion]: { transition: "none" },
  },
});

globalStyle(`${sidebar} ${swipeTrack}:is([data-open], [data-swiping]) ${rowContent} > :is(${icon}, ${countSlot}, ${workerLed})`, {
  display: "none",
});

export const actions = style({
  display: "flex",
  flexShrink: 0,
  alignItems: "center",
  gap: space[1],
  whiteSpace: "nowrap",
  selectors: { "&:not(:empty)": { paddingLeft: space[1] } },
});

export const close = style({});
buttonRule(close, {
  ...bareButton,
  flexShrink: 0,
  height: size[8],
  paddingInline: space[2.5],
  borderRadius: 0,
  color: color.text,
  background: tint(color.text, 10),
  transition: `background ${ease}`,
});
buttonRule(`${close}:hover`, { background: tint(color.text, 16) });
buttonRule(`${close}:focus-visible`, { boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}` });

export const remove = style({});
buttonRule(remove, {
  ...bareButton,
  flexShrink: 0,
  height: size[8],
  paddingInline: space[2.5],
  borderRadius: 0,
  color: color.danger,
  background: tint(color.danger, 15),
  transition: `background ${ease}`,
});
buttonRule(`${remove}:hover`, { background: tint(color.danger, 24) });
buttonRule(`${remove}:focus-visible`, { boxShadow: `inset 0 0 0 ${stroke[2]} ${color.danger}` });

/** 워크스페이스 머리줄의 세션 정리 완료 버튼 — 정리 중일 때 추가 버튼들 자리에 선다. */
export const done = style({});
buttonRule(done, {
  ...bareButton,
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  flexShrink: 0,
  height: size[7],
  marginRight: space[0.5],
  paddingInline: `${space[1.5]} ${space[2]}`,
  borderRadius: radius.xs,
  color: color.accent,
  background: tint(color.accent, 12),
  boxShadow: `inset 0 0 0 ${stroke[1]} ${tint(color.accent, 28)}`,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  animation: `${revealRow} ${motion.duration.enter} ${motion.ease.out} backwards`,
  transition: `background ${ease}, box-shadow ${ease}`,
  "@media": { [responsive.reducedMotion]: { animation: "none" } },
});
buttonRule(`${done}:hover`, { background: tint(color.accent, 20), boxShadow: `inset 0 0 0 ${stroke[1]} ${tint(color.accent, 40)}` });
buttonRule(`${done}:focus-visible`, { boxShadow: `inset 0 0 0 ${stroke[2]} ${color.accent}` });

// ── 사이드바 너비 리사이즈 핸들 ──────────────────────────────────

export const resizeHandle = style({
  position: "relative",
  zIndex: zIndex.above,
  flex: `0 0 ${size[2]}`,
  width: size[2],
  marginInline: `calc(${size[2]} / -2)`,
  border: "none",
  touchAction: "none",
  userSelect: "none",
  "@media": {
    [responsive.drawer]: { display: "none" },
    [responsive.expanded]: {
      transition: `opacity ${motion.duration.fast} ${motion.ease.out}, visibility 0s`,
      selectors: {
        "[data-sidebar=collapsed] &": {
          opacity: 0,
          pointerEvents: "none",
          visibility: "hidden",
          transition: `opacity ${motion.duration.fast} ${motion.ease.out}, visibility 0s linear ${motion.duration.fast}`,
        },
      },
    },
  },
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

// ── 숨겨진 Popcat 오버레이 ───────────────────────────────────────

export const popcat = style({
  position: "absolute",
  left: 0,
  right: 0,
  bottom: 0,
  zIndex: zIndex.above,
  display: "flex",
  justifyContent: "flex-start",
  paddingLeft: space[2],
  pointerEvents: "none",
  userSelect: "none",
  transform: "translateY(100%)",
  transition: "transform 1.5s linear",
  selectors: {
    "&[data-shown]": { transform: "translateY(0)" },
  },
  "@media": {
    [responsive.reducedMotion]: { transition: "none" },
  },
});

export const popcatImg = style({
  display: "block",
  width: "75%",
  maxWidth: `calc(${size[12]} * 4)`,
  height: "auto",
  objectFit: "contain",
});

// ── 끌어 옮기기 — 모양은 공용 drag.css 한 벌, 여기는 떠오른 행의 바탕만 ────

globalStyle(`${workspace}[data-dragging]`, { background: surface.workspaceOpen });
globalStyle(`${row}[data-dragging]`, { background: surface.selectedRow, color: color.text });
