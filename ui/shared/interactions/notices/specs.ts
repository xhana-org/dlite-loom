// 표 — 앱 전역의 알림 자리(slot)와 표시 방식. 알림이 뜨는 자리는 전부 여기 한 곳에 선언한다.
// 기계장치(중앙 상태)는 index.ts, 단일 렌더러는 shared/components/NoticeSlot.tsx.

export type NoticeTone = "info" | "warn" | "error";
export type NoticeMode = "chip" | "inline";

export interface NoticeSlotSpec {
  /** chip: 화면 하단 중앙 플로팅 칩(레이아웃 비간섭) · inline: 해당 섹션 내부에 융합되는 1줄 바. */
  mode: NoticeMode;
  /** 액션이 없고 상세가 접혀 있을 때 자동으로 닫히는 시간(ms). 생략하면 수동 닫기/해제까지 유지. */
  autoDismissMs?: number;
}

export const NOTICE_SLOTS = {
  /** 전역 일시 알림(워크스페이스·탭·드롭·파일 첨부·전송 실패 등). MainShell 하단 1곳에 렌더링. */
  global: { mode: "chip", autoDismissMs: 5_000 },
  /** 터미널 섹션 내부 상태 안내(실제 로컬 셸 실패·종료 등). 탭(scope)별 1개. */
  terminal: { mode: "inline" },
  /** Git 화면 내부 오류 안내. */
  git: { mode: "inline" },
} as const satisfies Record<string, NoticeSlotSpec>;

export type NoticeSlot = keyof typeof NOTICE_SLOTS;
