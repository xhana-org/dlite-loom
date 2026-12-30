// 표 — 받는 자리(drop zone)마다 받는 kind. 끌기를 쓰는 자리는 전부 여기 한 곳에 선다.
// 끌리는 건 { kind, id } 하나뿐이고, 놓이면 받는 자리의 onDrop이 그걸 어떻게 읽을지 정한다(순서 변경·복제 등).
// 기계장치는 index.ts, 모양은 drag.css.ts.

export type DragKind = "dialogSection" | "docBlock" | "workspace" | "tab" | "worker" | "view" | "usage" | "launcherItem" | "filePath" | "folderPath" | "graphNode" | "preset";

export interface ZoneSpec {
  accepts: readonly DragKind[];
}

export const DROP_ZONES = {
  /** 한 세션의 미리보기 탭 목록. */
  previewTabs: { accepts: ["view"] },
  /** 채팅을 둘러싼 고정 자리(위·입력창 위·오른쪽). 목록이 아니라 영역이다(dropArea). */
  stageSides: { accepts: ["view"] },
  /** 앱 하단바의 한쪽 끝. 사용량은 여기서만 옮긴다. */
  footer: { accepts: ["view", "usage"] },
  /** 다이얼로그의 섹션 목록(사용량 창의 에이전트 박스). */
  dialogSections: { accepts: ["dialogSection"] },
  /** 노드 문서의 본문 블록. */
  docBlocks: { accepts: ["docBlock"] },
  /** 사이드바 워크스페이스 목록. */
  workspaceList: { accepts: ["workspace"] },
  /** 사이드바 개별 워크스페이스 항목(dropArea) — 프리셋을 놓아 그 워크스페이스에 적용한다. */
  workspaceTarget: { accepts: ["preset"] },
  /** 한 워크스페이스의 탭(에이전트·터미널). 탭은 제 워커들을 달고 한 덩어리로 움직인다. */
  tabList: { accepts: ["tab"] },
  /** 한 탭 밑의 워커들 — 탭 목록과 같은 요소에 단다. */
  workerList: { accepts: ["worker"] },
  /** 프리뷰 홈 화면의 자유 셀 그리드(dropArea). */
  launcherGrid: { accepts: ["launcherItem"] },
  /** 채팅 입력창(dropArea) — 폴더뷰에서 끈 파일/폴더 경로를 텍스트로 입력한다. */
  chatComposer: { accepts: ["filePath", "folderPath"] },
  /** 채팅 창 영역(dropArea) — 폴더뷰에서 끈 파일을 채팅 위 오버레이로 연다. */
  chatStage: { accepts: ["filePath"] },
  /** 터미널 명령어 입력 칸(dropArea) — 폴더뷰에서 끈 파일/폴더 경로를 입력한다. */
  terminalCommand: { accepts: ["filePath", "folderPath"] },
  /** 스킬 베이크 그래프 캔버스(dropArea) — 노드 추가·이동·외부(사이드바 등) 드롭과 프리셋 열기를 한 길로 받는다. */
  graphCanvas: { accepts: ["graphNode", "preset"] },
} as const satisfies Record<string, ZoneSpec>;

export type ZoneName = keyof typeof DROP_ZONES;
