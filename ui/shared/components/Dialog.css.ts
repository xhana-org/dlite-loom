import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { mix, tint } from "../tokens/color";
import { bottomSheetGrabber, bottomSheetPull, bottomSheetPullSelectors, dialogScrim } from "../tokens/dialog";
import { vars } from "../tokens/theme.css";
import { responsive } from "../tokens/responsive";

const { color, font, radius, shadow, space, stroke, container, size, layout, motion, icon } = vars;

// 모든 다이얼로그의 한 벌 모양 — 사이드바와 같은 말투: 옅게 가라앉은 바탕, 둥근 카드에 묶인 줄,
// 제목 뒤로 흐르는 가는 선, 강조색 그림, 고른 줄은 옅은 채움.
const soft = tint(color.text, 6);
const divide = `${stroke[1]} solid ${color.border}`;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const compact = responsive.compact;

const base = {
  padding: 0,
  display: "flex",
  flexDirection: "column",
  background: color.surface,
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius["3xl"],
  boxShadow: shadow.float,
  overflow: "hidden",
  selectors: {
    "&::backdrop": dialogScrim,
  },
} as const;
const rise = keyframes({ from: { transform: "translateY(100%)" } });
const spin = keyframes({ to: { transform: "rotate(360deg)" } });
const sheetMotion = `${motion.duration.base} ${motion.ease.out}`;
export const wide = style({
  ...base,
  width: container["3xl"],
  height: "min(560px, 85dvh)",
  // 좁은 화면에서는 아래에서 올라오는 시트 — 목차와 섹션이 한 번에 하나씩 서므로 폭 전체를 쓴다.
  // 끌어내리는 동안 --sheet-pull만큼 내려가고(data-pulling 동안은 손가락을 바로 따른다), data-leaving이면 끝까지 내려간다.
  "@media": {
    [compact]: {
      inset: "auto 0 0",
      width: "100%",
      height: "auto",
      maxWidth: "none",
      // 기본 높이로 올라오고, 내용이 더 길면 92dvh까지 늘어난다.
      minHeight: "68dvh",
      maxHeight: "92dvh",
      margin: 0,
      border: "none",
      borderRadius: `${radius["3xl"]} ${radius["3xl"]} 0 0`,
      paddingBottom: "env(safe-area-inset-bottom)",
      ...bottomSheetPull(),
      animation: `${rise} ${sheetMotion}`,
      selectors: bottomSheetPullSelectors,
    },
    [`${compact} and ${responsive.reducedMotion}`]: { animation: "none", transition: "none" },
  },
});
/** 시트 맨 위의 손잡이 — 끌어내릴 수 있다는 표시. 시트일 때만 선다. */
export const grabber = style({
  ...bottomSheetGrabber,
  marginTop: space[1],
});
globalStyle(`${wide} > ${grabber}`, { "@media": { [compact]: { display: "block" } } });
export const narrow = style({
  ...base,
  width: container.lg,
  maxHeight: "85vh",
});
/** 다이얼로그 안 규칙의 뿌리 — 작업 화면 전역의 button·input 모양을 이긴다. */
const root = `:is(${wide}, ${narrow})`;

// ── 머리줄 ────────────────────────────────────────────────────────────────────

/** 좁은 화면에서 섹션 안 → 목차로 돌아가는 머리줄 버튼. */
export const back = style({});
export const header = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minHeight: size[12],
  padding: `${space[2]} ${space[3]} ${space[2]} ${space[5]}`,
  borderBottom: divide,
});
// 시트의 머리줄은 얕게, 제목은 목차 카드의 그림 줄과 같은 들여쓰기로(뒤로 버튼이 설 때만 왼쪽으로 붙인다).
globalStyle(`${wide} ${header}`, {
  "@media": {
    [compact]: {
      minHeight: size[10],
      padding: `${space[1]} ${space[3]} ${space[0.5]} ${space[5]}`,
      borderBottom: "none",
    },
  },
});
globalStyle(`${wide} ${header}:has(> button${back})`, {
  "@media": { [compact]: { paddingLeft: space[2] } },
});
globalStyle(`${header} > strong`, {
  flex: 1,
  minWidth: 0,
  fontSize: font.size.base,
  fontWeight: font.weight.semibold,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});
// 제목 옆에 바로 붙는 토글(에이전트 사용량 등)이 있으면 제목은 내용만큼만 차지하고 토글이 오른쪽 버튼들을 끝으로 민다.
globalStyle(`${header}:has(> [role=group]) > strong`, { flex: "0 1 auto" });
globalStyle(`${header} > [role=group]`, { marginRight: "auto" });
// 머리줄 버튼(닫기 등)은 사이드바 머리의 옅은 칩처럼.
globalStyle(`${root} ${header} > button`, {
  background: color.raised,
  color: color.text,
  padding: `${space[1.5]} ${space[3]}`,
  borderRadius: radius.full,
});
globalStyle(`${root} ${header} > button:hover:enabled`, { background: color.hover });
/** 제목 왼쪽 그림 — 타이틀바 톱니와 같은 그림, 바탕 없이 글자색. */
export const titleIcon = style({
  display: "grid",
  placeItems: "center",
  flex: "0 0 auto",
  marginRight: space[0.5],
  color: color.text,
});
globalStyle(`${titleIcon} > svg`, { width: icon.lg, height: icon.lg });
/** 그림만 있는 둥근 버튼(닫기 등) — 손가락 히트박스를 넉넉히(좁은 화면 44px 상당). */
export const iconButton = style({});
globalStyle(`${root} button${iconButton}`, {
  display: "grid",
  placeItems: "center",
  width: size[10],
  height: size[10],
  flex: "0 0 auto",
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: color.raised,
  color: color.textMuted,
  transition: `background ${ease}, color ${ease}`,
  "@media": { [compact]: { width: size[12], height: size[12] } },
});
// 시트는 끌어내리거나 바깥을 눌러 닫으므로 머리줄의 그림 버튼(닫기)은 접는다.
globalStyle(`${root}${wide} ${header} > button${iconButton}`, { "@media": { [compact]: { display: "none" } } });
globalStyle(`${root} button${iconButton}:hover:enabled`, { background: color.hover, color: color.text });
globalStyle(`${root} button${iconButton}${iconButton} > svg`, { width: icon.lg, height: icon.lg });
globalStyle(`${root} ${header} > button${iconButton}`, {
  background: "transparent",
  padding: 0,
});
globalStyle(`${root} ${header} > button${iconButton}:hover:enabled`, {
  background: color.hover,
  color: color.text,
});
globalStyle(`${root} ${header} > button${iconButton}${iconButton} > svg`, {
  width: `calc(${icon.lg} * 1.2)`,
  height: `calc(${icon.lg} * 1.2)`,
});
globalStyle(`${root} button${iconButton}[data-spinning] > svg`, {
  animation: `${spin} ${motion.duration.loop} linear infinite`,
  "@media": { [responsive.reducedMotion]: { animation: "none" } },
});
/** 좁은 화면에서 섹션 안 → 목차로 돌아가는 머리줄 버튼. */
globalStyle(`${root} ${header} > button${back}`, {
  display: "grid",
  placeItems: "center",
  width: size[10],
  height: size[10],
  padding: 0,
  background: "transparent",
  color: color.text,
});
globalStyle(`${root} ${header} > button${back}:hover`, { background: color.hover });

// ── 목차 ──────────────────────────────────────────────────────────────────────

export const body = style({ display: "flex", flex: 1, minHeight: 0 });
export const nav = style({
  position: "relative",
  zIndex: vars.zIndex.raised,
  display: "flex",
  flexDirection: "column",
  gap: space[1],
  width: layout.dialogNav,
  flex: `0 0 ${layout.dialogNav}`,
  padding: space[2.5],
  background: mix(color.surface, 35, color.bg),
  boxShadow: "1px 0 0 rgb(0 0 0 / .14), 4px 0 12px rgb(0 0 0 / .16)",
  overflowY: "auto",
});
globalStyle(`${root} ${nav} button`, {
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minHeight: size[10],
  padding: `0 ${space[2.5]} 0 ${space[1.5]}`,
  background: "transparent",
  border: "none",
  borderRadius: radius.xl,
  textAlign: "left",
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`${root} ${nav} button:hover`, { background: tint(color.text, 5), color: color.text });
globalStyle(`${root} ${nav} button[aria-current=true]`, {
  background: tint(color.selected, 55),
  color: color.text,
  fontWeight: font.weight.semibold,
});
export const navLabel = style({
  flex: 1,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
});
globalStyle(`${nav} button > svg`, {
  width: icon.lg,
  height: icon.lg,
  flex: "0 0 auto",
  color: color.textMuted,
});
// 좁은 화면의 목차는 그 자체가 한 화면이다 — 사이드바 워크스페이스처럼 둥근 카드 하나에 넉넉한 줄.
// 목차가 스크롤을 맡고, 카드는 안쪽 묶음(navList)이 그려 줄 수만큼만 선다 — 시트가 기본 높이로 남을 때 빈 카드가 늘어나지 않게.
globalStyle(`${wide} ${nav}`, {
  "@media": {
    [compact]: {
      width: "auto",
      flex: "1 1 auto",
      padding: `${space[2]} ${space[3]} ${space[3]}`,
      background: "transparent",
      boxShadow: "none",
    },
  },
});
/** 목차 줄 묶음 — 넓은 화면에서는 없는 것과 같고, 시트에서는 둥근 카드다. */
export const navList = style({
  display: "contents",
  "@media": {
    [compact]: {
      display: "flex",
      flexDirection: "column",
      gap: space[0.5],
      padding: space[1.5],
      borderRadius: radius.xl,
      background: color.surfaceLight,
    },
  },
});
globalStyle(`${root}${wide} ${nav} button`, {
  "@media": {
    [compact]: {
      minHeight: size[12],
      gap: space[3],
      paddingInline: `${space[1.5]} ${space[2]}`,
      color: color.text,
      fontSize: font.size.sm,
      fontWeight: font.weight.semibold,
    },
  },
});
globalStyle(`${root}${wide} ${nav} button[aria-current=true]`, {
  "@media": { [compact]: { background: "transparent" } },
});

/** 섹션 그림 — 사이드바 제목의 그림 칩처럼 옅은 네모 위 강조색. */
export const sectionIcon = style({
  display: "grid",
  placeItems: "center",
  width: size[7],
  height: size[7],
  flex: "0 0 auto",
  borderRadius: radius.lg,
  background: soft,
  color: color.accent,
  "@media": { [compact]: { width: size[8], height: size[8] } },
});
globalStyle(`${sectionIcon} > svg`, { width: icon.md, height: icon.md });
/** 글 앞의 작은 그림(기기가 들어온 길 등). */
export const noteBadge = style({
  display: "inline-flex",
  verticalAlign: "-0.15em",
  marginRight: space[1.5],
  color: color.accent,
});
globalStyle(`${noteBadge} > svg`, { width: "1em", height: "1em" });
export const providerIcon = style({
  width: icon.md,
  height: icon.md,
  flex: "0 0 auto",
  color: color.text,
});

// ── 섹션 ──────────────────────────────────────────────────────────────────────

export const sections = style({
  flex: 1,
  minWidth: 0,
  overflowY: "auto",
  padding: `${space[3]} ${space[5]} ${space[5]}`,
  "@media": { [compact]: { padding: `${space[2]} ${space[3]} ${space[5]}` } },
});
export const section = style({
  position: "relative",
  paddingBlock: space[2],
  borderRadius: radius.xl,
  selectors: {
    "& + &": { marginTop: space[2] },
    /** 끌리는 모양은 drag.css 한 벌이고, 여기는 떠오른 박스의 바탕만. */
    "&[data-dragging]": { background: color.surface },
  },
});
export const sectionHead = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minHeight: size[8],
  margin: `0 ${space[1]} ${space[2]}`,
  selectors: {
    "&[data-reorderable]": {
      cursor: "grab",
      userSelect: "none",
      WebkitUserSelect: "none",
      WebkitTouchCallout: "none",
    },
  },
});
globalStyle(`${sectionHead}[data-reorderable] *`, {
  userSelect: "none",
  WebkitUserSelect: "none",
  WebkitTouchCallout: "none",
});
export const dragHandle = style({
  display: "grid",
  placeItems: "center",
  flex: "0 0 auto",
  color: color.textMuted,
  opacity: 0.65,
  transition: `opacity ${ease}, color ${ease}`,
});
globalStyle(`${dragHandle} > svg`, { width: icon.sm, height: icon.sm });
globalStyle(`${sectionHead}[data-reorderable]:hover ${dragHandle}, ${section}[data-dragging] ${dragHandle}`, {
  opacity: 1,
  color: color.text,
});
globalStyle(`${sectionHead}:has(> button${iconButton})`, {
  marginRight: space[4],
  "@media": { [compact]: { marginRight: space[3.5] } },
});
globalStyle(`${root} ${sectionHead} > button${iconButton}`, {
  width: size[8],
  height: size[8],
});
globalStyle(`${root} ${sectionHead} > button${iconButton}${iconButton} > svg`, {
  width: icon.md,
  height: icon.md,
});
// 제목 뒤로 흐르는 가는 선 — 사이드바의 Workspace 머리와 같다.
globalStyle(`${sectionHead} > h3`, {
  display: "flex",
  alignItems: "center",
  gap: space[3],
  flex: 1,
  minWidth: 0,
  margin: 0,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  whiteSpace: "nowrap",
});
globalStyle(`${sectionHead} > h3::after`, {
  content: '""',
  flex: 1,
  height: stroke[1],
  background: color.border,
});
// 좁은 화면에서 섹션 하나만 보일 때 제목은 머리줄에 있으므로 섹션 머리는 접는다(동작 버튼이 있으면 남긴다).
globalStyle(`${wide}[data-paged] ${sectionHead}`, {
  "@media": { [compact]: { display: "none" } },
});
globalStyle(`${wide}[data-paged] ${sectionHead}:has(button)`, {
  "@media": { [compact]: { display: "flex" } },
});

/** 섹션 안의 하위 카드 묶음 — 각 그룹이 소제목 + 독립 카드로 나뉜다. */
export const groupList = style({
  display: "flex",
  flexDirection: "column",
  gap: space[4],
});
export const group = style({
  display: "flex",
  flexDirection: "column",
  gap: space[1.5],
});
export const groupHead = style({
  display: "flex",
  alignItems: "baseline",
  gap: space[2],
  paddingInline: space[1],
});
globalStyle(`${groupHead} > h4`, {
  margin: 0,
  fontSize: font.size.xs,
  fontWeight: font.weight.semibold,
  color: color.textMuted,
});
export const groupHint = style({
  fontSize: font.size.xs,
  color: color.textMuted,
  opacity: 0.75,
});

/** 섹션의 칸들을 묶는 카드 — 줄 사이는 가는 선. */
const subtleDivide = `${stroke[1]} solid ${tint(color.border, 55)}`;
export const card = style({
  display: "flex",
  flexDirection: "column",
  padding: `${space[0.5]} ${space[4]}`,
  borderRadius: radius.xl,
  border: subtleDivide,
  background: color.surfaceLight,
  boxShadow: "0 1px 2px rgb(0 0 0 / .14)",
  "@media": { [compact]: { paddingInline: space[3.5] } },
});
globalStyle(`${card} > * + *`, { borderTop: subtleDivide });
// 카드 안의 홀로 선 버튼(테스트 알림 전송 등)은 줄 하나를 차지하고 왼쪽에 선다.
globalStyle(`${root} ${card} > button`, {
  alignSelf: "flex-start",
  marginBlock: space[3],
  background: color.raised,
  color: color.text,
  padding: `${space[2]} ${space[3.5]}`,
});
globalStyle(`${root} ${card} > button:hover:enabled`, { background: color.hover });
globalStyle(`${card} > button + *, ${card} > * + button`, { borderTop: "none" });
globalStyle(`${card} > p`, { paddingBlock: space[3] });

/** 카드 안의 가로 동작 버튼 묶음. */
export const actionRow = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: space[2],
  paddingBlock: space[2.5],
});
globalStyle(`${root} ${actionRow} > button`, {
  background: color.raised,
  border: `${stroke[1]} solid ${color.border}`,
  color: color.text,
  borderRadius: radius.lg,
  padding: `${space[1.5]} ${space[3]}`,
  fontSize: font.size.xs,
  transition: `background ${ease}, border-color ${ease}, color ${ease}`,
});
globalStyle(`${root} ${actionRow} > button:hover:enabled`, {
  background: color.hover,
  borderColor: color.textMuted,
});

/** 고르는 줄 — 줄 전체가 버튼이고, 오른쪽 동작만 따로 눌린다. */
export const pickRow = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minHeight: size[12],
});
export const pick = style({});
globalStyle(`${root} ${pickRow} > button.${pick}`, {
  display: "flex",
  alignItems: "center",
  gap: space[3],
  flex: 1,
  minWidth: 0,
  minHeight: size[10],
  padding: `0 ${space[1]}`,
  background: "transparent",
  border: "none",
  borderRadius: radius.lg,
  color: color.text,
  textAlign: "left",
  transition: `background ${ease}`,
});
globalStyle(`${pickRow}:not([data-current]) > button.${pick}:disabled, ${pickRow} > button:not(.${pick}):disabled`, { opacity: 0.4 });
globalStyle(`${root} ${pickRow} > button.${pick}:hover:enabled`, { background: tint(color.text, 5) });
export const pickLabel = style({
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});
globalStyle(`${pickRow}[data-current] ${pickLabel}`, { fontWeight: font.weight.semibold });
export const pickText = style({
  marginLeft: "auto",
  flexShrink: 0,
  color: color.textMuted,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
});
globalStyle(`${root} ${pickRow} > button:not(.${pick})`, {
  flex: "0 0 auto",
  background: color.raised,
  border: `${stroke[1]} solid ${color.border}`,
  color: color.text,
  borderRadius: radius.lg,
  padding: `${space[1]} ${space[3]}`,
  fontSize: font.size.xs,
  transition: `background ${ease}, border-color ${ease}`,
});
globalStyle(`${root} ${pickRow} > button:not(.${pick}):hover:enabled`, {
  background: color.hover,
  borderColor: color.textMuted,
});

export const noteValueAction = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[2.5],
  flex: "0 1 auto",
  minWidth: 0,
  "@media": { [compact]: { justifyContent: "space-between", width: "100%" } },
});
globalStyle(`${root} ${noteValueAction} > button`, {
  flex: "0 0 auto",
  background: color.raised,
  border: `${stroke[1]} solid ${color.border}`,
  color: color.text,
  borderRadius: radius.lg,
  padding: `${space[1]} ${space[3]}`,
  fontSize: font.size.xs,
  transition: `background ${ease}, border-color ${ease}`,
});
globalStyle(`${root} ${noteValueAction} > button:hover:enabled`, {
  background: color.hover,
  borderColor: color.textMuted,
});

export const noteRow = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: space[3],
  paddingBlock: space[2.5],
});
globalStyle(`${noteRow} > p`, {
  fontVariantNumeric: "tabular-nums",
});
globalStyle(`${root} ${noteRow} > button`, {
  flex: "0 0 auto",
  background: color.raised,
  color: color.text,
  padding: `${space[1.5]} ${space[3]}`,
});
globalStyle(`${root} ${noteRow} > button:hover:enabled`, { background: color.hover });

export const footer = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: space[2],
  padding: `${space[3]} ${space[5]}`,
  borderTop: divide,
});
globalStyle(`${footer} > p`, { flex: 1, margin: 0 });
export const primary = style({});
globalStyle(`button.${primary}:enabled`, {
  background: color.accent,
  color: color.onAccent,
  borderColor: color.accent,
});
globalStyle(`button.${primary}:enabled:hover`, { background: mix(color.text, 14, color.accent) });
globalStyle(`${root} ${card} > button${primary}:enabled, ${root} ${actionRow} > button${primary}:enabled`, {
  background: color.accent,
  color: color.onAccent,
  borderColor: color.accent,
});
globalStyle(`${root} ${card} > button${primary}:enabled:hover, ${root} ${actionRow} > button${primary}:enabled:hover`, {
  background: mix(color.text, 14, color.accent),
  borderColor: mix(color.text, 14, color.accent),
});

export const dangerBtn = style({});
globalStyle(`${root} button.${dangerBtn}:enabled`, {
  background: tint(color.danger, 12),
  border: `${stroke[1]} solid ${tint(color.danger, 35)}`,
  color: color.danger,
});
globalStyle(`${root} button.${dangerBtn}:enabled:hover`, {
  background: tint(color.danger, 20),
  borderColor: tint(color.danger, 55),
  color: color.danger,
});

// ── 칸 ────────────────────────────────────────────────────────────────────────

export const row = style({
  display: "flex",
  alignItems: "center",
  gap: space[5],
  minHeight: size[12],
  paddingBlock: space[3],
  // 좁은 화면: 이름·설명 위, 고르는 것은 아래 한 줄을 다 쓴다.
  "@media": {
    [compact]: {
      flexDirection: "column",
      alignItems: "stretch",
      gap: space[2.5],
      paddingBlock: space[3.5],
    },
  },
});
globalStyle(`${row} > *`, {
  "@media": { [compact]: { flex: "0 0 auto", maxWidth: "none" } },
});
globalStyle(`${row}${row}${row} button[aria-pressed]`, {
  whiteSpace: "nowrap",
  "@media": { [compact]: { paddingInline: space[2] } },
});
export const text = style({
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: space[1],
});
globalStyle(`${text} > b`, { fontSize: font.size.sm, fontWeight: font.weight.semibold });
globalStyle(`${text} > span`, {
  color: color.textMuted,
  fontSize: font.size.xs,
  lineHeight: 1.5,
});

// 숫자 칸 — 옅은 알약 안의 숫자, 단위, 그리고 같은 말투의 '기본값'.
export const numericInputRow = style({
  display: "flex",
  alignItems: "center",
  gap: space[1.5],
  flex: "0 0 auto",
});
globalStyle(`${root} ${numericInputRow} input`, {
  width: "6.5em",
  height: size[10],
  padding: `0 ${space[3]}`,
  border: `${stroke[1]} solid transparent`,
  borderRadius: radius.lg,
  background: soft,
  color: color.text,
  textAlign: "right",
  fontWeight: font.weight.semibold,
  fontVariantNumeric: "tabular-nums",
  outline: "none",
  transition: `background ${ease}, border-color ${ease}`,
});
globalStyle(`${root} ${numericInputRow} input:hover`, { background: tint(color.text, 9) });
globalStyle(`${root} ${numericInputRow} input:focus`, {
  background: color.bg,
  borderColor: color.border,
  outline: "none",
});
globalStyle(`${root} ${numericInputRow} input[aria-invalid=true]`, { borderColor: color.danger });
globalStyle(`${root} ${numericInputRow} > button`, {
  height: size[10],
  padding: `0 ${space[3]}`,
  background: "transparent",
  color: color.textMuted,
});
globalStyle(`${root} ${numericInputRow} > button:hover:enabled`, { background: color.hover, color: color.text });
globalStyle(`${root} ${numericInputRow} > button:disabled`, { opacity: 0.35 });
export const unit = style({
  minWidth: "1.5em",
  color: color.textMuted,
  fontSize: font.size.xs,
});

export const select = style({
  flex: "0 1 22em",
  minWidth: "10em",
  maxWidth: "60%",
});
export const stack = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-end",
  gap: space[1],
  "@media": { [compact]: { alignItems: "flex-start" } },
});
export const muted = style({
  color: color.textMuted,
  fontSize: font.size.xs,
  margin: 0,
  lineHeight: 1.5,
});
export const danger = style({
  color: color.danger,
  fontSize: font.size.xs,
  margin: 0,
});
export const warn = style({
  margin: `0 0 ${space[3]}`,
  padding: `${space[2.5]} ${space[3]}`,
  borderRadius: radius.xl,
  background: tint(color.warning, 12),
  color: color.warning,
  fontSize: font.size.xs,
  lineHeight: 1.5,
});

export const level = {
  ok: style({}),
  warn: style({ color: color.warning }),
  full: style({ color: color.danger }),
};
export const meter = style({
  display: "grid",
  gridTemplateColumns: `var(--meter-label-width, 7em) 1fr ${size[8]}`,
  gridTemplateRows: "auto auto",
  columnGap: space[3],
  rowGap: 0,
  alignItems: "center",
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
  paddingBlock: space[2],
});
export const meterLabel = style({
  gridColumn: 1,
  gridRow: 1,
  minWidth: 0,
  lineHeight: 1.15,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
});
export const track = style({
  gridColumn: 2,
  gridRow: 1,
  height: size[1.5],
  borderRadius: radius.full,
  background: color.bg,
  overflow: "hidden",
});
export const fill = style({
  width: "calc(var(--meter-percent, 0) * 1%)",
  height: "100%",
  background: color.accent,
  transition: `width ${ease}`,
});
globalStyle(`${fill}.${level.warn}`, { background: color.warning });
globalStyle(`${fill}.${level.full}`, { background: color.danger });
export const meterAside = style({
  gridColumn: 1,
  gridRow: 2,
  minWidth: 0,
  color: color.textMuted,
  fontSize: font.size.xs,
  lineHeight: 1.15,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
});
export const meterPercentTrack = style({
  gridColumn: 2,
  gridRow: 2,
  position: "relative",
  height: "1.15em",
  lineHeight: 1.15,
});
export const meterPercent = style({
  position: "absolute",
  top: 0,
  left: "calc(var(--meter-percent, 0) * 1%)",
  transform: "translateX(calc(var(--meter-percent, 0) * -1%))",
  whiteSpace: "nowrap",
  transition: `left ${ease}, transform ${ease}`,
});
export const meterAction = style({
  gridColumn: 3,
  gridRow: "1 / span 2",
  display: "grid",
  placeItems: "center",
  alignSelf: "center",
});
globalStyle(`${root} ${meterAction} > button${iconButton}`, {
  width: size[8],
  height: size[8],
  background: "transparent",
  color: color.textMuted,
});
globalStyle(`${root} ${meterAction} > button${iconButton}${iconButton} > svg`, {
  width: icon.md,
  height: icon.md,
});
globalStyle(`${root} ${meterAction} > button${iconButton}:hover:enabled`, {
  background: color.hover,
  color: color.text,
});
globalStyle(`${root} ${meterAction} > button${iconButton}[data-tone=emphasis]`, {
  color: color.text,
});
globalStyle(`${root} ${meterAction} > button${iconButton}[aria-pressed=true]`, {
  color: color.accent,
});
globalStyle(`${root} ${meterAction} > button${iconButton}[aria-pressed=true]:hover:enabled`, {
  background: color.hover,
  color: color.accent,
});
export const picture = style({
  display: "block",
  width: "min(220px,60vw)",
  aspectRatio: "1",
  margin: `${space[3]} auto`,
  borderRadius: radius.lg,
});

/** 한 줄 글 칸(주소 등) — 숫자 칸과 같은 옅은 알약. */
export const textInput = style({
  width: "16em",
  minWidth: 0,
  "@media": { [compact]: { width: "100%" } },
});
globalStyle(`${root} input${textInput}`, {
  height: size[10],
  padding: `0 ${space[3]}`,
  border: `${stroke[1]} solid transparent`,
  borderRadius: radius.lg,
  background: soft,
  outline: "none",
});
globalStyle(`${root} input${textInput}:focus`, { background: color.bg, borderColor: color.border, outline: "none" });
