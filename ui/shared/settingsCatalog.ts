import type { DialogIcon } from "./interactions/dialog";

// 설정의 화면 쪽 단일 표. 키·종류·기본값·한도는 백엔드 core/policy `KEYS`가 진실이고, 여기는
// 키마다 화면 말(이름·안내·단위)과 보일 조건만 둔다. 어느 분류에 어떤 순서로 서는지는 GROUPS.
// 설정 하나 추가 = `KEYS` 한 줄 + SPECS 한 줄 + GROUPS의 자리 하나. 값의 TS 타입은 SPECS의
// `kind`에서 나온다(SettingValues). 두 끝의 키·종류가 맞는지는 dialogs.test.mjs가 본다.

type Words = {
  label: string;
  hint: string;
  /** 이 토글 키가 켜져 있을 때만 보인다. */
  when?: string;
};

/** 한 설정의 화면 정의. kind는 백엔드 `Kind`와 같은 낱말이다. */
export type Spec = Words & (
  /** choices: 끔·켬 자리에 보일 두 이름, false 먼저. */
  | { kind: "toggle"; choices?: readonly [string, string] }
  /** unit: 숫자 뒤 단위. steps: 숫자 대신 이름 단계(min부터 하나씩). time: 자정부터 분(HH:MM). */
  | { kind: "count"; unit?: string; steps?: readonly string[]; time?: boolean }
  /** choices: 백엔드 선택지 순서대로 하나씩의 이름. */
  | { kind: "choice"; choices: readonly string[] }
  /** 에이전트별 낱말. 설정 창이 에이전트마다 칸을 펼친다(label은 그 섹션 제목). */
  | { kind: "perAgent" }
);

const OFF_ON = ["끔", "켬"] as const;
const FOLD = ["펼치기", "접기"] as const;

export const SPECS = {
  "language": { kind: "choice", label: "언어", choices: ["한국어", "English"], hint: "새 파이프라인을 이 언어의 기본 구성으로 시작" },
  "appearance.textSize": { kind: "count", label: "글자 크기", steps: ["작게", "보통", "크게", "매우 크게"], hint: "글자와 아이콘 크기 변경" },
  "appearance.highContrast": { kind: "toggle", label: "대비", choices: ["기본", "높게"], hint: "글자를 선명하게 표시" },
  "appearance.reduceMotion": { kind: "toggle", label: "애니메이션 감소", choices: OFF_ON, hint: "화면 전환과 버튼 효과 감소" },
  "chat.historyLines": { kind: "count", label: "기록 보관 줄 수", unit: "줄", hint: "세션마다 채팅 기록을 이만큼 보관" },
  "chat.showInputTokens": { kind: "toggle", label: "입력 토큰 표시", choices: OFF_ON, hint: "각 응답 아래에 입력 토큰 수 표시" },
  "chat.showOutputTokens": { kind: "toggle", label: "출력 토큰 표시", choices: OFF_ON, hint: "각 응답 아래에 출력 토큰 수 표시" },
  "chat.showCacheHit": { kind: "toggle", label: "캐시 적중률 표시", choices: OFF_ON, hint: "각 응답 아래에 KV캐시 적중률 표시" },
  "chat.showTimestamp": { kind: "toggle", label: "응답 시간 표시", choices: OFF_ON, hint: "각 응답 아래에 응답 시각 표시" },
  "chat.foldThought": { kind: "toggle", label: "생각 표시", choices: FOLD, hint: "에이전트의 생각 과정을 접어서 표시하거나 바로 펼침" },
  "chat.foldRead": { kind: "toggle", label: "읽기 도구 표시", choices: FOLD, hint: "파일·스킬 읽기 도구 호출의 펼침 설정" },
  "chat.foldSearch": { kind: "toggle", label: "검색 도구 표시", choices: FOLD, hint: "파일·내용 검색 도구 호출의 펼침 설정" },
  "chat.foldEdit": { kind: "toggle", label: "수정 도구 표시", choices: FOLD, hint: "파일 수정·diff 도구 호출의 펼침 설정" },
  "chat.foldExecute": { kind: "toggle", label: "실행 도구 표시", choices: FOLD, hint: "명령 실행 도구 호출의 펼침 설정" },
  "chat.foldOther": { kind: "toggle", label: "기타 도구 표시", choices: FOLD, hint: "기타 도구 호출의 펼침 설정" },
  "chat.peersAfterIdle": { kind: "toggle", label: "오래 쉰 뒤 워커 현황 전달", choices: OFF_ON, hint: "그룹 루트 세션이 1시간 넘게 답이 없다가 입력하면 peers 결과를 함께 보냄" },
  "links.webInBrowser": { kind: "toggle", label: "웹 링크 열기", choices: ["인앱 프리뷰", "기본 브라우저"], hint: "웹주소 클릭시 브라우저 열리는 설정, Ctrl+클릭은 반대" },
  "usage.showUsed": { kind: "toggle", label: "표시 방식", choices: ["남음", "사용됨"], hint: "사용량 표시 설정" },
  "usage.autoPoll": { kind: "toggle", label: "자동 조회", choices: OFF_ON, hint: "에이전트 사용량을 주기적으로 자동 조회" },
  "usage.activePollMinutes": { kind: "count", label: "활성 시 조회 주기", unit: "분", hint: "활동 중일 때 사용량 조회 간격", when: "usage.autoPoll" },
  "usage.idlePollMinutes": { kind: "count", label: "비활성 시 조회 주기", unit: "분", hint: "활동이 없을 때 사용량 조회 간격", when: "usage.autoPoll" },
  "agents.permissionMode": { kind: "perAgent", label: "에이전트 권한", hint: "세션이 열릴 때 이 모드로 시작" },
  "agents.runtime": { kind: "perAgent", label: "에이전트 실행 위치", hint: "에이전트 어댑터가 실행될 곳" },
  "agents.xhanaRule": { kind: "perAgent", label: "xhana 허용", hint: "에이전트 설정에 xhana 허용 규칙을 넣을지 물어본 답" },
  "agents.account": { kind: "perAgent", label: "에이전트 계정", hint: "새 세션이 로그인할 계정" },
  "agents.shown": { kind: "perAgent", label: "프로바이더와 모델 켬", hint: "켠 것만 모델 선택창에 보이고, 켠 프로바이더의 사용량만 상태바에 나와요. 선택창의 톱니에서 바꿔요" },
  "agents.updated": { kind: "perAgent", label: "마지막 업데이트", hint: "앱에서 프로바이더를 설치하거나 업데이트한 때" },
  "agents.relay": { kind: "toggle", label: "릴레이", hint: "사용량 한도에 걸린 세션을 다른 계정으로 넘겨 이어 가요. 꺼져 있으면 넘기지 않고, 에이전트의 xhana relay도 거절돼요" },
  "agents.relaySession": { kind: "choice", label: "릴레이 이어 가는 곳", choices: ["같은 창", "새 창"], hint: "지금 창에서 이어 갈지, 새 창을 열어 이어 갈지(지금 창은 멈춘 그대로 남아요). 좌석은 늘 같은 창", when: "agents.relay" },
  "agents.relayTurns": { kind: "count", label: "넘겨줄 턴 수", hint: "다른 계정의 새 세션이 받는 마지막 턴 수. 다 합쳐 넘겨줄 수 있는 줄 수를 넘으면 오래된 턴부터 빠져요", unit: "턴", when: "agents.relay" },
  "agents.relayTarget": { kind: "perAgent", label: "릴레이 대상", hint: "새 세션의 계정이 사용량 한도에 걸리면 넘어가 이어 갈 계정(다른 프로바이더도), 고른 모델이 있으면 그 모델" },
  "terminal.rows": { kind: "count", label: "터미널 높이", unit: "줄", hint: "백그라운드 터미널 사이즈 고정 높이" },
  "terminal.fontSize": { kind: "count", label: "터미널 글자 크기", unit: "px", hint: "터미널 화면의 글자 크기" },
  "terminal.lineHeight": { kind: "count", label: "터미널 줄 높이", unit: "%", hint: "글자 크기에 대한 줄 높이 비율" },
  "notifications.quotaReset": { kind: "toggle", label: "한도 리셋 알림", choices: OFF_ON, hint: "사용 한도가 초기화될 때 알림 받기" },
  "notifications.taskComplete": { kind: "toggle", label: "작업 완료 알림", choices: OFF_ON, hint: "턴이 끝나면 알림 받기(역할은 작업 완료 알림을 켠 것만)" },
  "notifications.waitingOnUser": { kind: "toggle", label: "응답 대기 알림", choices: OFF_ON, hint: "권한 요청이나 질문이 오면 알림 받기" },
  "notifications.quietHours": { kind: "toggle", label: "방해 금지 시간", choices: OFF_ON, hint: "설정한 시간대에는 알림을 보내지 않아요." },
  "notifications.quietStart": { kind: "count", label: "방해 금지 시작", time: true, hint: "데스크톱 시각으로 이 시간부터는 알림을 보내지 않아요.", when: "notifications.quietHours" },
  "notifications.quietEnd": { kind: "count", label: "방해 금지 종료", time: true, hint: "데스크톱 시각으로 이 시간부터 알림을 다시 보내요.", when: "notifications.quietHours" },
} as const satisfies Record<string, Spec>;

export type SettingKey = keyof typeof SPECS;
type ValueOf<K extends Spec["kind"]> =
  K extends "toggle" ? boolean : K extends "count" ? number : K extends "choice" ? string : Record<string, string>;
/** 키마다 값의 타입. 에이전트별 값은 에이전트 키 → 낱말(""은 기본값). */
export type SettingValues = { [K in SettingKey]: ValueOf<(typeof SPECS)[K]["kind"]> };

export type Group = { title: string; icon: DialogIcon; keys: readonly SettingKey[] };

/** 설정 창의 분류. 순서는 키가 서는 순서다. 분류끼리의 순서와 분류가 아닌 섹션(실행 위치·권한·
 * 모바일)은 설정 창 설계도(interactions/dialogs/index.ts)가 정한다. 에이전트별 키는 분류에 없다. */
export const GROUPS = {
  general: { title: "일반", icon: "settings", keys: ["language"] },
  appearance: { title: "화면 및 접근성", icon: "text-size", keys: ["appearance.textSize", "appearance.highContrast", "appearance.reduceMotion"] },
  chat: {
    title: "채팅", icon: "chat",
    keys: ["chat.historyLines", "chat.showInputTokens", "chat.showOutputTokens", "chat.showCacheHit", "chat.showTimestamp",
      "chat.foldThought", "chat.foldRead", "chat.foldSearch", "chat.foldEdit", "chat.foldExecute", "chat.foldOther", "chat.peersAfterIdle", "links.webInBrowser"],
  },
  usage: { title: "사용량", icon: "usage", keys: ["usage.showUsed", "usage.autoPoll", "usage.activePollMinutes", "usage.idlePollMinutes"] },
  terminal: { title: "터미널", icon: "terminal", keys: ["terminal.rows", "terminal.fontSize", "terminal.lineHeight"] },
  /** 에이전트마다의 계정 칸 뒤에, 계정을 더 둔 에이전트가 있을 때만 선다. */
  accounts: { title: "에이전트 계정", icon: "agent", keys: ["agents.relay", "agents.relaySession", "agents.relayTurns"] },
  /** 이 기기 구독·시험 전송 칸 뒤에 선다. */
  notify: {
    title: "알림", icon: "notify",
    keys: ["notifications.quotaReset", "notifications.taskComplete", "notifications.waitingOnUser",
      "notifications.quietHours", "notifications.quietStart", "notifications.quietEnd"],
  },
} as const satisfies Record<string, Group>;

export type GroupId = keyof typeof GROUPS;
