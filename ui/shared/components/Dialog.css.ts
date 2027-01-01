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
  background: color.bg,
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.md,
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
  width: container["4xl"],
  height: "min(784px, 88dvh)",
  // 좁은 화면에서는 아래에서 올라오는 시트 — 목차와 섹션이 한 번에 하나씩 서므로 폭 전체를 쓴다.
  // 끌어내리는 동안 --sheet-pull만큼 내려가고(data-pulling 동안은 손가락을 바로 따른다), data-leaving이면 끝까지 내려간다.
  "@media": {
    [compact]: {
      inset: "auto 0 0",
      width: "100%",
      // 고른 섹션에 따라 키가 출렁이지 않게 한 높이로 선다. 긴 내용은 안에서 스크롤한다.
      height: "80dvh",
      maxWidth: "none",
      maxHeight: "none",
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
  maxHeight: "85dvh",
  "@media": {
    [compact]: {
      borderRadius: radius.xl,
      border: `${stroke[1]} solid ${tint(color.border, 60)}`,
    },
  },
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
// 시트의 머리줄은 얕게, 제목은 목차 카드의 그림 줄과 같은 들여쓰기로.
globalStyle(`${wide} ${header}`, {
  "@media": {
    [compact]: {
      minHeight: size[10],
      padding: `${space[1]} ${space[3.5]} ${space[0.5]} ${space[5]}`,
      borderBottom: "none",
    },
  },
});
globalStyle(`${wide} ${header}:has(> button${back})`, {
  "@media": { [compact]: { paddingLeft: space[6] } },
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
globalStyle(`${header}:has(> :is([role=group], [role=spinbutton])) > strong`, { flex: "0 1 auto" });
globalStyle(`${header} > :is([role=group], [role=spinbutton])`, { marginRight: "auto" });
globalStyle(`${root} ${header} > [role=spinbutton]:is(:hover, :focus-within)`, { background: "transparent" });
// 머리줄 버튼(테마 전환 등)은 사이드바 머리의 옅은 칩처럼.
/** 제목 왼쪽 그림 — 타이틀바 톱니와 같은 그림, 바탕 없이 글자색. */
export const titleIcon = style({
  display: "grid",
  placeItems: "center",
  flex: "0 0 auto",
  marginRight: space[0.5],
  color: color.text,
});
globalStyle(`${titleIcon} > svg`, { width: icon.lg, height: icon.lg });
globalStyle(`${wide} ${header}:has(> button${back}) > ${titleIcon}`, {
  "@media": { [compact]: { color: color.accent } },
});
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
globalStyle(`${root} button${iconButton}[data-danger]`, { color: tint(color.danger, 70) });
globalStyle(`${root} button${iconButton}[data-danger]:hover:enabled`, {
  background: tint(color.danger, 14),
  color: color.danger,
});
globalStyle(`${root} button${iconButton}${iconButton} > svg`, { width: icon.lg, height: icon.lg });
globalStyle(`${root} ${header} > button:not(${iconButton}):not(${back}) > svg`, {
  width: icon.sm,
  height: icon.sm,
  flexShrink: 0,
});
globalStyle(`${root} ${header} > button${iconButton}`, {
  border: "none",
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
/** 좁은 화면에서 섹션 안 → 목차로 돌아가는 머리줄 원형 버튼(우측 끝). */
globalStyle(`${root} ${header} > button${back}`, {
  display: "grid",
  placeItems: "center",
  flex: "0 0 auto",
  width: size[9],
  height: size[9],
  padding: 0,
  borderRadius: radius.full,
  border: `${stroke[1]} solid ${tint(color.text, 24)}`,
  background: tint(color.text, 4),
  color: color.text,
  outline: "none",
  transition: `background ${ease}, border-color ${ease}, color ${ease}`,
});
globalStyle(`${root} ${header} > button${back} > svg`, {
  width: icon.lg,
  height: icon.lg,
});
globalStyle(`${root} ${header} > button${back}:hover`, {
  background: color.hover,
  borderColor: tint(color.text, 45),
});
globalStyle(`${root} ${header} > button${back}:focus-visible`, {
  boxShadow: `0 0 0 ${stroke[1]} ${tint(color.text, 55)}`,
});

// ── 목차 ──────────────────────────────────────────────────────────────────────

export const body = style({ display: "flex", flex: "1 1 auto", minHeight: 0 });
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
  boxShadow: `1px 0 0 ${tint(color.border, 55)}, 2px 0 8px rgb(0 0 0 / .08)`,
  overflowY: "auto",
});
globalStyle(`${root} ${nav} button`, {
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minHeight: size[10],
  padding: `${space[1.5]} ${space[3]} ${space[1.5]} ${space[2.5]}`,
  background: "transparent",
  border: "none",
  borderRadius: radius.sm,
  textAlign: "left",
  color: color.textMuted,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`${root} ${nav} button:hover`, { background: tint(color.text, 5), color: color.text });
globalStyle(`${root} ${nav} button[aria-current=true]`, {
  background: tint(color.selected, 55),
  color: color.text,
  fontWeight: font.weight.semibold,
});
globalStyle(`${root} ${nav} button:not([data-bottom=yes]) + button[data-bottom=yes]`, {
  marginTop: "auto",
  "@media": { [compact]: { marginTop: 0 } },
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
      borderRadius: radius.xs,
      background: color.surface,
    },
  },
});
globalStyle(`${root}${wide} ${nav} button`, {
  "@media": {
    [compact]: {
      minHeight: size[12],
      gap: space[2.5],
      paddingInline: `${space[2.5]} ${space[2]}`,
      color: color.text,
      fontSize: font.size.base,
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
  width: size[8],
  height: size[8],
  flex: "0 0 auto",
  borderRadius: radius.xs,
  background: soft,
  color: color.accent,
  "@media": { [compact]: { width: size[9], height: size[9] } },
});
globalStyle(`${sectionIcon} > svg`, { width: icon.lg, height: icon.lg });
globalStyle(`${nav} ${sectionIcon}`, {
  width: "auto",
  height: "auto",
  background: "transparent",
});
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
  flex: "1 1 auto",
  minWidth: 0,
  minHeight: 0,
  overflowY: "auto",
  // 쪽이 옆에서 밀려 들어오거나 끌리는 동안 가로 스크롤바가 생기지 않게.
  overflowX: "hidden",
  padding: `${space[3]} ${space[5]} ${space[5]}`,
  "@media": { [compact]: { padding: `${space[2]} ${space[3]} ${space[5]}` } },
});
globalStyle(`${narrow} :is(${nav}, ${sections})`, {
  scrollbarWidth: "thin",
  scrollbarColor: `${tint(color.text, 10)} transparent`,
});
globalStyle(`${narrow} :is(${nav}, ${sections}):hover`, {
  scrollbarColor: `${tint(color.text, 24)} transparent`,
});
// 설정 창(wide)은 길게 스크롤할 일이 드물어 스크롤바를 어디서도 그리지 않는다. 스크롤은 그대로 된다.
globalStyle(`${wide}, ${wide} *`, { scrollbarWidth: "none" });
globalStyle(`${wide}::-webkit-scrollbar, ${wide} *::-webkit-scrollbar`, { display: "none" });
globalStyle(`${root} :is(${nav}, ${sections})::-webkit-scrollbar`, {
  width: size[1.5],
  background: "transparent",
});
globalStyle(`${root} :is(${nav}, ${sections})::-webkit-scrollbar-track`, {
  background: "transparent",
});
globalStyle(`${root} :is(${nav}, ${sections})::-webkit-scrollbar-thumb`, {
  background: tint(color.text, 10),
  borderRadius: radius.full,
});
globalStyle(`${root} :is(${nav}, ${sections}):hover::-webkit-scrollbar-thumb`, {
  background: tint(color.text, 22),
});
globalStyle(`${root} :is(${nav}, ${sections})::-webkit-scrollbar-thumb:hover`, {
  background: tint(color.text, 34),
});
export const section = style({
  position: "relative",
  paddingBlock: space[2],
  borderRadius: radius.xl,
  selectors: {
    "& + &": { marginTop: space[2] },
    /** 끌리는 모양은 drag.css 한 벌이고, 여기는 떠오른 박스의 바탕만. */
    "&[data-dragging]": { background: color.bg },
  },
});
export const sectionHead = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minHeight: size[8],
  margin: `0 ${space[1]} ${space[4]}`,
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
globalStyle(`${wide}[data-paged] ${sectionHead}:has(> button${iconButton})`, {
  marginRight: space[1],
  "@media": { [compact]: { marginRight: space[3.5] } },
});
globalStyle(`${root} ${sectionHead} > button${iconButton}`, {
  width: size[8],
  height: size[8],
});
globalStyle(`${root}${wide}[data-paged] ${sectionHead} > button${iconButton}`, {
  background: "transparent",
});
globalStyle(`${root}${wide}[data-paged] ${sectionHead} > button${iconButton}:hover:enabled`, {
  background: color.hover,
  color: color.text,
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
  gap: space[5],
});
const slideForward = keyframes({ from: { opacity: 0, transform: "translateX(2.5rem)" } });
const slideBack = keyframes({ from: { opacity: 0, transform: "translateX(-2.5rem)" } });
globalStyle(`${groupList}[data-slide=forward]`, {
  animation: `${slideForward} ${motion.duration.base} ${motion.ease.out}`,
  "@media": { [responsive.reducedMotion]: { animation: "none" } },
});
globalStyle(`${groupList}[data-slide=back]`, {
  animation: `${slideBack} ${motion.duration.base} ${motion.ease.out}`,
  "@media": { [responsive.reducedMotion]: { animation: "none" } },
});
/** 손가락을 따라 끌리는 동안과, 놓은 뒤 제자리로 돌아오는 동안. */
globalStyle(`${groupList}[data-pulling]`, { transform: "translateX(var(--page-pull, 0px))", animation: "none" });
globalStyle(`${groupList}[data-settling]`, { transform: "translateX(0px)", transition: `transform ${motion.duration.base} ${motion.ease.out}` });
export const group = style({
  display: "flex",
  flexDirection: "column",
  gap: space[2],
});
export const groupHead = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  paddingInline: space[1],
});
export const groupBadge = style({
  display: "inline-flex",
  alignItems: "center",
  flex: "0 0 auto",
  color: color.accent,
});
globalStyle(`${groupBadge} > svg`, { width: icon.sm, height: icon.sm });
globalStyle(`${groupHead} > h4`, {
  margin: 0,
  fontSize: font.size.sm,
  fontWeight: font.weight.bold,
  color: color.text,
  letterSpacing: "0.01em",
});
export const groupHint = style({
  fontSize: font.size.xs,
  color: color.textMuted,
  opacity: 0.75,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "pre-line",
});
export const groupActions = style({
  marginLeft: "auto",
  display: "inline-flex",
  alignItems: "center",
  gap: space[1],
  flex: "0 0 auto",
});
/** 자세히 보기 카드 소제목 맨 앞의 뒤로 가기. */
export const groupBack = style({});
globalStyle(`${root} ${groupHead} > button${groupBack}`, {
  display: "grid",
  placeItems: "center",
  width: size[7],
  height: size[7],
  marginLeft: `calc(-1 * ${space[1]})`,
  padding: 0,
  border: "none",
  borderRadius: radius.full,
  background: "transparent",
  color: color.textMuted,
  transition: `background ${ease}, color ${ease}`,
  "@media": { [compact]: { width: size[8], height: size[8] } },
});
globalStyle(`${root} ${groupHead} > button${groupBack}:hover`, { background: color.hover, color: color.text });
globalStyle(`${root} ${groupHead} > button${groupBack} > svg`, { width: icon.md, height: icon.md });
globalStyle(`${root} ${groupActions} > button${iconButton}`, {
  width: size[7],
  height: size[7],
  background: "transparent",
  "@media": { [compact]: { width: size[8], height: size[8] } },
});
globalStyle(`${root} ${groupActions} > button${iconButton}${iconButton} > svg`, {
  width: icon.md,
  height: icon.md,
});

/** 섹션의 칸들을 묶는 카드 — 줄 사이는 가는 선. */
const subtleDivide = `${stroke[1]} solid ${tint(color.border, 55)}`;
export const card = style({
  display: "flex",
  flexDirection: "column",
  padding: `${space[0.5]} ${space[4]}`,
  borderRadius: radius.xs,
  background: color.surface,
  "@media": { [compact]: { paddingInline: space[3.5] } },
});
globalStyle(`${card} > * + *`, { borderTop: subtleDivide });
// 카드 안의 홀로 선 버튼(테스트 알림 전송 등)은 줄 하나를 차지하고 왼쪽에 선다.
globalStyle(`${root} ${card} > button, ${root} ${sections} > button`, {
  alignSelf: "flex-start",
  marginBlock: space[3],
});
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
export const pickSub = style({
  flexShrink: 0,
  marginLeft: `calc(-1 * ${space[1]})`,
  color: color.textMuted,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
});
export const pickText = style({
  marginLeft: "auto",
  flexShrink: 0,
  color: color.textMuted,
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
});

export const noteValueAction = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[2.5],
  flex: "0 1 auto",
  minWidth: 0,
  "@media": { [compact]: { justifyContent: "space-between", width: "100%" } },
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

export const footer = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: space[2],
  padding: `${space[3]} ${space[5]}`,
  borderTop: divide,
});
globalStyle(`${footer} > p`, { flex: 1, margin: 0 });
globalStyle(`${root} ${footer} > button`, {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  height: size[8],
  padding: `0 ${space[3.5]}`,
  border: "none",
  borderRadius: radius.md,
  background: color.raised,
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  cursor: "pointer",
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`${root} ${footer} > button:hover:enabled`, { background: color.hover });
export const primary = style({});
globalStyle(`button.${primary}:enabled`, {
  background: color.accent,
  color: color.onAccent,
  borderColor: color.accent,
});
globalStyle(`button.${primary}:enabled:hover`, { background: mix(color.text, 14, color.accent) });
globalStyle(`${root} ${card} > button${primary}:enabled, ${root} ${actionRow} > button${primary}:enabled, ${root} ${groupActions} > button${primary}:enabled, ${root} ${footer} > button${primary}:enabled`, {
  background: color.accent,
  color: color.onAccent,
  borderColor: color.accent,
});
globalStyle(`${root} ${card} > button${primary}:enabled:hover, ${root} ${actionRow} > button${primary}:enabled:hover, ${root} ${groupActions} > button${primary}:enabled:hover, ${root} ${footer} > button${primary}:enabled:hover`, {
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
// 컴팩트한 인라인 컨트롤(MatrixToggle, CyclePicker, NumberStepper, 모바일 WheelPicker 트리거)은 좁은 화면에서도 한 줄에 나란히 둔다.
globalStyle(`${row}:has(> :is(button[role=switch], [role=spinbutton], [data-stepper], [data-select-trigger]))`, {
  "@media": {
    [compact]: {
      flexDirection: "row",
      alignItems: "center",
      gap: space[3],
    },
  },
});
globalStyle(`${row}:has(> :is(button[role=switch], [role=spinbutton], [data-stepper], [data-select-trigger])) > ${text}`, {
  "@media": { [compact]: { flex: "1 1 0%", minWidth: 0 } },
});
export const titleLine = style({
  display: "flex",
  alignItems: "baseline",
  flexWrap: "wrap",
  columnGap: space[2],
  rowGap: space[0.5],
});
globalStyle(`${titleLine} > b`, {
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  color: color.text,
  transition: `color ${motion.duration.fast} ${motion.ease.standard}`,
});
globalStyle(`${row}:has(button[role=switch][aria-checked=false]) ${titleLine} > b`, {
  color: tint(color.text, 62),
});
export const inlineStatus = style({});
globalStyle(`${root} button.${inlineStatus}${inlineStatus}`, {
  display: "inline-flex",
  alignItems: "center",
  padding: 0,
  margin: 0,
  border: "none",
  borderRadius: radius.xs,
  background: "transparent",
  color: tint(color.text, 48),
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  lineHeight: 1.2,
  cursor: "pointer",
  userSelect: "none",
  outline: "none",
  transition: `color ${ease}`,
});
globalStyle(`${row}:has(button[role=switch][aria-checked=false]) button.${inlineStatus}${inlineStatus}`, {
  color: tint(color.text, 34),
});
globalStyle(`${root} button.${inlineStatus}${inlineStatus}:hover:enabled`, {
  color: tint(color.text, 80),
});
globalStyle(`${root} button.${inlineStatus}${inlineStatus}:active:enabled`, {
  color: color.text,
});
globalStyle(`${root} button.${inlineStatus}${inlineStatus}:focus-visible`, {
  color: color.text,
  textDecoration: "underline",
});
globalStyle(`${root} button.${inlineStatus}${inlineStatus}:disabled`, {
  opacity: 0.45,
  cursor: "default",
});
globalStyle(`${text} > span`, {
  color: color.textMuted,
  fontSize: font.size.xs,
  lineHeight: 1.5,
  whiteSpace: "pre-line",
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
  flex: "0 1 auto",
  minWidth: 0,
  maxWidth: "55%",
});
globalStyle(`${root} select.${select}`, {
  border: "none",
  borderRadius: radius.sm,
  background: "transparent",
  padding: `${space[1]} ${space[1.5]}`,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  textAlign: "right",
  outline: "none",
});
globalStyle(`${root} select.${select}:enabled:hover`, {
  background: tint(color.text, 5),
});
globalStyle(`${root} select.${select}:focus-visible`, {
  background: tint(color.text, 5),
  outline: "none",
});
export const selectTrigger = style({});
globalStyle(`${root} button.${selectTrigger}${selectTrigger}`, {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: space[1.5],
  flex: "0 1 auto",
  minWidth: 0,
  maxWidth: "52%",
  height: size[9],
  padding: `0 ${space[1.5]}`,
  margin: 0,
  border: "none",
  borderRadius: radius.sm,
  background: "transparent",
  color: color.text,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
  cursor: "pointer",
  outline: "none",
  transition: `background ${ease}`,
});
globalStyle(`${root} button.${selectTrigger}${selectTrigger}:enabled:hover`, {
  background: tint(color.text, 5),
});
globalStyle(`${root} button.${selectTrigger}${selectTrigger}:disabled`, {
  color: color.textMuted,
  cursor: "default",
});
globalStyle(`${root} button.${selectTrigger}${selectTrigger} > span`, {
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});
globalStyle(`${root} button.${selectTrigger}${selectTrigger} > svg`, {
  width: icon.md,
  height: icon.md,
  flexShrink: 0,
  color: color.textMuted,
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
  whiteSpace: "pre-line",
});
export const danger = style({
  color: color.danger,
  fontSize: font.size.xs,
  margin: 0,
  whiteSpace: "pre-line",
});
export const warn = style({
  margin: `0 0 ${space[3]}`,
  padding: `${space[2.5]} ${space[3]}`,
  borderRadius: radius.xl,
  background: tint(color.warning, 12),
  color: color.warning,
  fontSize: font.size.xs,
  lineHeight: 1.5,
  whiteSpace: "pre-line",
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
  borderRadius: radius.sm,
  background: soft,
  outline: "none",
});
globalStyle(`${root} input${textInput}:focus`, { background: color.bg, borderColor: color.border, outline: "none" });

/** 토글 왼쪽에 작은 동작(삭제 등)이 붙는 스위치 자리. */
export const switchAction = style({
  display: "inline-flex",
  alignItems: "center",
  gap: space[2],
  flex: "0 0 auto",
});
globalStyle(`${root} ${switchAction} > button${iconButton}`, {
  width: size[8],
  height: size[8],
  background: "transparent",
});
globalStyle(`${root} ${switchAction} > button${iconButton}${iconButton} > svg`, { width: icon.md, height: icon.md });

/** 보내는 글 칸: 카드의 한 줄을 입력 칸이 채우고, 오른쪽에 보내기 버튼. */
export const submitRow = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  paddingBlock: space[1.5],
});
/** 입력 칸과 그 위에 겹치는 흐린 자동완성 글. */
export const completing = style({ display: "grid", alignItems: "center", flex: "1 1 auto", minWidth: 0 });
globalStyle(`${root} ${completing} > input${textInput}`, { gridArea: "1 / 1", width: "100%" });
export const completion = style({
  // 입력 칸의 안쪽 여백에 테두리를 더한 자리에서 글이 시작한다.
  paddingInline: `calc(${space[3]} + ${stroke[1]})`,
});
globalStyle(`${completing} > ${completion}`, { whiteSpace: "pre" });
// 한 줄 입력칸만 든 카드는 좌우 여백도 좁게(카드 기본보다 2스텝).
globalStyle(`${card}:has(> ${submitRow}:only-child)`, { paddingInline: space[3] });

// ── 작은 동작 버튼: 한 벌 ─────────────────────────────────────────────────────
// 머리줄·섹션 머리·소제목·카드·가로 묶음·값 옆·고르는 줄 어디에 서든 같은 상자다.
// 자리마다 다른 것은 자리 규칙(머리줄의 둥근 칩, 카드에서의 여백, 입력 칸 옆 높이)만 따로 둔다.
const actionButton = [
  `${root} ${header} > button:not(${iconButton}):not(${back})`,
  `${root} ${sectionHead} > button:not(${iconButton})`,
  `${root} ${groupActions} > button:not(${iconButton})`,
  `${root} ${card} > button`,
  `${root} ${sections} > button`,
  `${root} ${actionRow} > button`,
  `${root} ${noteValueAction} > button`,
  `${root} ${noteRow} > button`,
  `${root} ${pickRow} > button:not(.${pick})`,
  `${root} ${submitRow} > button`,
];
const actionBox = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: space[1.5],
  flex: "0 0 auto",
  height: size[8],
  padding: `0 ${space[3]}`,
  borderRadius: radius.sm,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  lineHeight: 1,
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: `background ${ease}, border-color ${ease}, color ${ease}`,
} as const;
globalStyle(actionButton.join(", "), actionBox);
// 색은 평범한 버튼만: 주 동작·위험 동작은 제 색을 지킨다.
const plain = actionButton.map((s) => `${s}:not(.${primary}):not(.${dangerBtn})`);
globalStyle(plain.join(", "), { background: color.raised, border: `${stroke[1]} solid ${color.border}`, color: color.text });
globalStyle(plain.map((s) => `${s}:hover:enabled`).join(", "), { background: color.hover, borderColor: color.textMuted });
globalStyle(actionButton.map((s) => `${s}:disabled`).join(", "), { opacity: 0.4, cursor: "default" });
// 자리 규칙: 머리줄은 사이드바 머리의 칩처럼 둥글고, 입력 칸 옆은 칸 높이에 맞춘다.
globalStyle(`${root} ${header} > button:not(${iconButton}):not(${back})`, { borderRadius: radius.full });
globalStyle(`${root} ${submitRow} > button`, { height: size[10] });
// 값 자리의 경고 글은 옆 버튼과 같은 높이의 칩이다(카드 위 알림 줄의 여백은 두지 않는다).
globalStyle(`${root} ${row} span${warn}`, {
  display: "inline-flex",
  alignItems: "center",
  height: size[8],
  margin: 0,
  padding: `0 ${space[3]}`,
  borderRadius: radius.lg,
  lineHeight: 1,
  whiteSpace: "nowrap",
});
