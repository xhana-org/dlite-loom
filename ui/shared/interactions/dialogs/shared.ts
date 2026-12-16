import type { DialogButton, DialogItem, DialogSection } from "../dialog";

// 로직부 공용 타입·칸. 각 도메인 스펙(settings.ts, quota.ts, remote.ts, install.ts)이 공유한다.
// 규칙:
// - 정의는 문맥만 읽는 순수 함수다. 신호·저장·호출은 다이얼로그를 여는 자리가 문맥에 담아 넘긴다.
// - run·pick·save는 한 줄이다. 핸들러를 하나 부른다.
// - null을 내면 그 칸(섹션)은 이번 조립에서 빠진다.

/** 칸 정의 사전과 섹션 정의 사전. status는 제목 옆 상태 글. */
export interface DialogSpecs<Item extends string, Section extends string, Ctx> {
  items: Record<Item, (ctx: Ctx) => DialogItem | null>;
  sections: Record<
    Section,
    (ctx: Ctx) => DialogSection | DialogSection[] | null
  >;
  status?: (ctx: Ctx) => string | undefined;
  reorderSections?: (ctx: Ctx) => ((order: string[]) => void) | undefined;
}

// ── 공용 칸 ───────────────────────────────────────────────────────────────────

export const closeButton = (close: () => void): DialogButton => ({
  kind: "button",
  id: "close",
  label: "닫기",
  icon: "close",
  run: close,
});

/** 입력한 수 — 범위 안의 정수가 아니면 null. 숫자 칸(count)의 판정이고 껍데기가 쓴다. */
export function parseCount(
  text: string,
  rule: { min: number; max: number },
): number | null {
  const trimmed = text.trim().replaceAll(",", "");
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= rule.min && value <= rule.max ? value : null;
}
