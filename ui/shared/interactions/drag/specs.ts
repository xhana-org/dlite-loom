// 표 — 받는 자리(drop zone)마다 받는 kind. 끌기를 쓰는 자리는 전부 여기 한 곳에 선다.
// 끌리는 건 { kind, id } 하나뿐이고, 놓이면 받는 자리의 onDrop이 그걸 어떻게 읽을지 정한다(순서 변경·복제 등).
// 기계장치는 index.ts, 모양은 drag.css.ts.

export type DragKind = "dialogSection";

export interface ZoneSpec {
  accepts: readonly DragKind[];
}

export const DROP_ZONES = {
  /** 다이얼로그의 섹션 목록(사용량 창의 에이전트 박스). */
  dialogSections: { accepts: ["dialogSection"] },
} as const satisfies Record<string, ZoneSpec>;

export type ZoneName = keyof typeof DROP_ZONES;
