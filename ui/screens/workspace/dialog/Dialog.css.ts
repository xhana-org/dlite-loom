import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";
import { responsive } from "../../../shared/tokens/responsive";

const { color, font, radius, shadow, space, stroke, container, size, layout, motion, icon } = vars;

// 모든 다이얼로그의 한 벌 모양 — 사이드바와 같은 말투: 옅게 가라앉은 바탕, 둥근 카드에 묶인 줄,
// 제목 뒤로 흐르는 가는 선, 강조색 그림, 고른 줄은 옅은 채움.
const tint = (color: string, amount: number) =>
  `color-mix(in srgb, ${color} ${amount}%, transparent)`;
const hover = tint(color.text, 5);
const soft = tint(color.text, 6);
const divide = `${stroke[1]} solid ${tint(color.text, 8)}`;
const ease = `${motion.duration.fast} ${motion.ease.standard}`;
const sunken = `color-mix(in srgb, ${color.surface} 45%, ${color.bg})`;
const compact = responsive.compact;

const base = {
  padding: 0,
  display: "flex",
  flexDirection: "column",
  background: sunken,
  color: color.text,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius["3xl"],
  boxShadow: shadow.float,
  overflow: "hidden",
  selectors: {
    "&::backdrop": { background: `rgb(from ${color.bg} r g b / 0.76)` },
  },
} as const;
const rise = keyframes({ from: { transform: "translateY(100%)" } });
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
      transform: "translateY(var(--sheet-pull, 0px))",
      transition: `transform ${sheetMotion}`,
      animation: `${rise} ${sheetMotion}`,
      selectors: {
        "&[data-pulling]": { transition: "none" },
        "&[data-leaving]": { transform: "translateY(100%)" },
      },
    },
    [`${compact} and ${responsive.reducedMotion}`]: { animation: "none", transition: "none" },
  },
});
/** 시트 맨 위의 손잡이 — 끌어내릴 수 있다는 표시. 시트일 때만 선다. */
export const grabber = style({
  display: "none",
  flex: "0 0 auto",
  alignSelf: "center",
  width: size[10],
  height: size[1],
  marginTop: space[1],
  borderRadius: radius.full,
  background: tint(color.text, 22),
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
// 머리줄 버튼(닫기 등)은 사이드바 머리의 옅은 칩처럼.
globalStyle(`${root} ${header} > button`, {
  background: soft,
  color: color.text,
  padding: `${space[1.5]} ${space[3]}`,
  borderRadius: radius.full,
});
globalStyle(`${root} ${header} > button:hover:enabled`, { background: color.selected });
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
  background: soft,
  color: color.textMuted,
  transition: `background ${ease}, color ${ease}`,
  "@media": { [compact]: { width: size[12], height: size[12] } },
});
// 시트는 끌어내리거나 바깥을 눌러 닫으므로 머리줄의 그림 버튼(닫기)은 접는다.
globalStyle(`${root}${wide} ${header} > button${iconButton}`, { "@media": { [compact]: { display: "none" } } });
globalStyle(`${root} button${iconButton}:hover:enabled`, { background: color.selected, color: color.text });
globalStyle(`${root} button${iconButton}${iconButton} > svg`, { width: icon.lg, height: icon.lg });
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
globalStyle(`${root} ${header} > button${back}:hover`, { background: hover });

// ── 목차 ──────────────────────────────────────────────────────────────────────

export const body = style({ display: "flex", flex: 1, minHeight: 0 });
export const nav = style({
  display: "flex",
  flexDirection: "column",
  gap: space[0.5],
  width: layout.dialogNav,
  flex: `0 0 ${layout.dialogNav}`,
  padding: space[2],
  borderRight: divide,
  overflowY: "auto",
});
globalStyle(`${root} ${nav} button`, {
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minHeight: size[10],
  padding: `0 ${space[2]} 0 ${space[1]}`,
  background: "transparent",
  border: "none",
  borderRadius: radius.lg,
  textAlign: "left",
  color: color.textMuted,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  transition: `background ${ease}, color ${ease}`,
});
globalStyle(`${root} ${nav} button:hover`, { background: hover, color: color.text });
globalStyle(`${root} ${nav} button[aria-current=true]`, {
  background: color.selected,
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
      borderRight: "none",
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
      background: hover,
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

// ── 섹션 ──────────────────────────────────────────────────────────────────────

export const sections = style({
  flex: 1,
  minWidth: 0,
  overflowY: "auto",
  padding: `${space[3]} ${space[5]} ${space[5]}`,
  "@media": { [compact]: { padding: `${space[2]} ${space[3]} ${space[5]}` } },
});
export const section = style({
  paddingBlock: space[2],
  selectors: { "& + &": { marginTop: space[2] } },
});
export const sectionHead = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  minHeight: size[8],
  margin: `0 ${space[1]} ${space[2]}`,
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
  background: tint(color.text, 14),
});
// 좁은 화면에서 섹션 하나만 보일 때 제목은 머리줄에 있으므로 섹션 머리는 접는다(동작 버튼이 있으면 남긴다).
globalStyle(`${wide}[data-paged] ${sectionHead}`, {
  "@media": { [compact]: { display: "none" } },
});
globalStyle(`${wide}[data-paged] ${sectionHead}:has(button)`, {
  "@media": { [compact]: { display: "flex" } },
});

/** 섹션의 칸들을 묶는 카드 — 줄 사이는 가는 선. */
export const card = style({
  display: "flex",
  flexDirection: "column",
  padding: `${space[0.5]} ${space[4]}`,
  borderRadius: radius.xl,
  background: hover,
  "@media": { [compact]: { paddingInline: space[3.5] } },
});
globalStyle(`${card} > * + *`, { borderTop: divide });
// 카드 안의 홀로 선 버튼(테스트 알림 전송 등)은 줄 하나를 차지하고 왼쪽에 선다.
globalStyle(`${root} ${card} > button`, {
  alignSelf: "flex-start",
  marginBlock: space[3],
  background: soft,
  color: color.text,
  padding: `${space[2]} ${space[3.5]}`,
});
globalStyle(`${root} ${card} > button:hover:enabled`, { background: color.selected });
globalStyle(`${card} > button + *, ${card} > * + button`, { borderTop: "none" });
globalStyle(`${card} > p`, { paddingBlock: space[3] });

export const footer = style({
  display: "flex",
  justifyContent: "flex-end",
  gap: space[2],
  padding: `${space[3]} ${space[5]}`,
  borderTop: divide,
});
export const primary = style({});
globalStyle(`button.${primary}:enabled`, {
  background: color.accent,
  color: color.ink,
  borderColor: color.accent,
});
globalStyle(`button.${primary}:enabled:hover`, { background: color.focus });
globalStyle(`${root} ${card} > button${primary}:enabled`, { background: color.accent, color: color.ink });
globalStyle(`${root} ${card} > button${primary}:enabled:hover`, { background: color.focus });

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
  borderColor: color.accent,
});
globalStyle(`${root} ${numericInputRow} input[aria-invalid=true]`, { borderColor: color.danger });
globalStyle(`${root} ${numericInputRow} > button`, {
  height: size[10],
  padding: `0 ${space[3]}`,
  background: "transparent",
  color: color.textMuted,
});
globalStyle(`${root} ${numericInputRow} > button:hover:enabled`, { background: hover, color: color.text });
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
  background: tint(color.gold, 12),
  color: color.gold,
  fontSize: font.size.xs,
  lineHeight: 1.5,
});

export const level = {
  ok: style({}),
  warn: style({ color: color.gold }),
  full: style({ color: color.danger }),
};
export const meter = style({
  display: "grid",
  gridTemplateColumns: "minmax(7em,auto) 1fr 3.5em",
  gap: space[2],
  alignItems: "center",
  fontSize: font.size.xs,
  fontVariantNumeric: "tabular-nums",
  paddingBlock: space[2],
});
export const track = style({
  height: size[1.5],
  borderRadius: radius.full,
  background: color.bg,
  overflow: "hidden",
});
export const fill = style({ width: "calc(var(--meter-percent, 0) * 1%)", height: "100%", background: color.accent });
globalStyle(`${fill}.${level.warn}`, { background: color.gold });
globalStyle(`${fill}.${level.full}`, { background: color.danger });
export const meterAside = style({
  gridColumn: "1 / -1",
  color: color.textMuted,
  fontSize: "0.75em",
  marginTop: `calc(-1 * ${space[0.5]})`,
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
globalStyle(`${root} input${textInput}:focus`, { background: color.bg, borderColor: color.accent });
