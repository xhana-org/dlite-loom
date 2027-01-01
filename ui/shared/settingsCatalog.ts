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
  /** 전용 UI(예: 아이콘 선택창)에서만 편집하고 설정 창 목록에는 노출하지 않는다. */
  hidden?: boolean;
};

/** 한 설정의 화면 정의. kind는 백엔드 `Kind`와 같은 낱말이다. */
export type Spec = Words & (
  /** choices: 끔·켬 자리에 보일 두 이름, false 먼저. cycle: 평평한 `< 항목 >` 선택기. */
  | { kind: "toggle"; choices?: readonly [string, string]; cycle?: boolean }
  /** unit: 숫자 뒤 단위. steps: 숫자 대신 이름 단계(min부터 하나씩). cycle: `< 항목 >` 선택기. time: 자정부터 분(HH:MM). */
  | { kind: "count"; unit?: string; steps?: readonly string[]; cycle?: boolean; time?: boolean }
  /** choices: 백엔드 선택지 순서대로 하나씩의 이름. dropdown: 드롭다운, cycle: 평평한 `< 항목 >` 선택기, switch: 2지선다 매트릭스 토글(false/true 순). */
  | { kind: "choice"; choices: readonly string[]; dropdown?: boolean; cycle?: boolean; switch?: boolean }
  /** 글 한 줄. placeholder: 비었을 때 보일 글. */
  | { kind: "text"; placeholder: string }
  /** 에이전트별 낱말. 설정 창이 에이전트마다 칸을 펼친다(label은 그 섹션 제목). */
  | { kind: "perAgent" }
);

const OFF_ON = ["끔", "켬"] as const;
const FOLD = ["펼치기", "접기", "숨기기"] as const;

export const SPECS = {
  "language": { kind: "choice", dropdown: true, label: "언어", choices: ["한국어", "English"], hint: "사용 언어" },
  "app.autostart": { kind: "toggle", label: "컴퓨터 시작 시 실행", choices: OFF_ON, hint: "백그라운드에서 최소 리소스로\n 다른기기 연결을 대기합니다." },
  "app.syncTo": { kind: "choice", cycle: true, hidden: true, label: "동기화 버전", choices: ["최신 배포 버전", "설치된 최고 버전"], hint: "뒤처진 데스크톱을 동기화할 때 설치할 버전" },
  "appearance.theme": { kind: "choice", switch: true, label: "테마", choices: ["다크", "라이트"], hint: "화면 테마" },
  "appearance.textSize": { kind: "count", cycle: true, label: "글자 크기", steps: ["작게", "보통", "크게", "매우 크게"], hint: "글자와 아이콘 크기 변경" },
  "appearance.highContrast": { kind: "toggle", cycle: true, label: "대비", choices: ["기본", "높게"], hint: "글자를 선명하게 표시" },
  "appearance.reduceMotion": { kind: "toggle", label: "애니메이션 감소", choices: OFF_ON, hint: "화면 전환과 버튼 효과 감소" },
  "appearance.fileIcons": { kind: "text", hidden: true, label: "파일 아이콘 규칙", placeholder: "{}", hint: "" },
  "chat.historyLines": { kind: "count", label: "기록 보관 줄 수", unit: "줄", hint: "세션마다 채팅 기록을 이만큼 보관" },
  "chat.showInputTokens": { kind: "toggle", label: "입력 토큰 표시", choices: OFF_ON, hint: "응답 아래에 입력 토큰 수 표시" },
  "chat.showOutputTokens": { kind: "toggle", label: "출력 토큰 표시", choices: OFF_ON, hint: "응답 아래에 출력 토큰 수 표시" },
  "chat.showCacheHit": { kind: "toggle", label: "캐시 적중률 표시", choices: OFF_ON, hint: "응답 아래에 KV캐시 적중률 표시" },
  "chat.showTimestamp": { kind: "toggle", label: "응답 시각 표시", choices: OFF_ON, hint: "응답 아래에 응답 시각 표시" },
  "chat.foldThought": { kind: "choice", cycle: true, label: "생각 표시", choices: FOLD, hint: "에이전트의 생각 과정 표시" },
  "chat.foldRead": { kind: "choice", cycle: true, label: "읽기 도구 표시", choices: FOLD, hint: "파일·스킬 읽기 도구 호출 표시" },
  "chat.foldSearch": { kind: "choice", cycle: true, label: "검색 도구 표시", choices: FOLD, hint: "파일·내용 검색 도구 호출 표시" },
  "chat.foldEdit": { kind: "choice", cycle: true, label: "수정 도구 표시", choices: FOLD, hint: "파일 수정·diff 도구 호출 표시" },
  "chat.foldExecute": { kind: "choice", cycle: true, label: "실행 도구 표시", choices: FOLD, hint: "명령 실행 도구 호출 표시" },
  "chat.foldOther": { kind: "choice", cycle: true, label: "기타 도구 표시", choices: FOLD, hint: "기타 도구 호출 표시" },
  "chat.peersAfterIdle": { kind: "toggle", label: "오래 쉰 뒤 워커 현황 전달", choices: OFF_ON, hint: "그룹 루트 세션 1시간 이상 idle시 세션 현황을 첫입력에 함께 보냄" },
  "links.webInBrowser": { kind: "toggle", cycle: true, label: "웹 링크 열기", choices: ["인앱 프리뷰", "기본 브라우저"], hint: "웹주소 클릭시 브라우저 열리는 설정, Ctrl+클릭은 반대" },
  "git.autoFetch": { kind: "toggle", label: "원격 자동 확인", choices: OFF_ON, hint: "Git화면에서 원격브랜치를 확인(fetch)합니다." },
  "git.autoFetchMinutes": { kind: "count", label: "확인 주기", unit: "분", hint: "Git 원격 확인 간격", when: "git.autoFetch" },
  "usage.showUsed": { kind: "toggle", cycle: true, label: "표시 방식", choices: ["남음", "사용됨"], hint: "사용량 표시 설정" },
  "usage.autoPoll": { kind: "toggle", label: "자동 조회", choices: OFF_ON, hint: "에이전트 사용량을 주기적으로 자동 조회" },
  "usage.activePollMinutes": { kind: "count", label: "활성 시 조회 주기", unit: "분", hint: "연결된 기기 활성 시, 조회 간격", when: "usage.autoPoll" },
  "usage.idlePollMinutes": { kind: "count", label: "비활성 시 조회 주기", unit: "분", hint: "연결된 모든 기기 비활성 시, 조회 간격", when: "usage.autoPoll" },
  "agents.permissionMode": { kind: "perAgent", label: "에이전트 권한", hint: "세션이 열릴 때 이 모드로 시작" },
  "agents.xhanaRule": { kind: "perAgent", label: "xhana 허용", hint: "에이전트 설정에 xhana 허용 규칙을 넣을지 물어본 답" },
  "agents.account": { kind: "perAgent", label: "에이전트 계정", hint: "새 세션이 로그인할 계정" },
  "agents.shown": { kind: "perAgent", label: "프로바이더와 모델 켬", hint: "켠 것만 모델 선택창에 보이고, 켠 프로바이더의 사용량만 상태바에 나와요. 선택창의 톱니에서 바꿔요" },
  "agents.updated": { kind: "perAgent", label: "마지막 업데이트", hint: "앱에서 프로바이더를 설치하거나 업데이트한 때" },
  "agents.relay": { kind: "toggle", label: "릴레이", hint: "사용량 한도에 걸린 세션을 다른 계정으로 넘겨 이어 가요. 꺼져 있으면 넘기지 않고, 에이전트의 xhana relay도 거절돼요" },
  "agents.relaySession": { kind: "choice", label: "릴레이 이어 가는 곳", choices: ["같은 창", "새 창"], hint: "지금 창에서 이어 갈지, 새 창을 열어 이어 갈지(지금 창은 멈춘 그대로 남아요). 좌석은 늘 같은 창", when: "agents.relay" },
  "agents.relayTurns": { kind: "count", label: "넘겨줄 턴 수", hint: "다른 계정의 새 세션이 받는 마지막 턴 수. 다 합쳐 넘겨줄 수 있는 줄 수를 넘으면 오래된 턴부터 빠져요", unit: "턴", when: "agents.relay" },
  "agents.relayTarget": { kind: "perAgent", label: "릴레이 대상", hint: "새 세션의 계정이 사용량 한도에 걸리면 넘어가 이어 갈 계정(다른 프로바이더도), 고른 모델이 있으면 그 모델" },
  "terminal.shell": { kind: "text", label: "기본 셸", placeholder: "자동", hint: "새 터미널이 여는 셸. 이름(pwsh, cmd, fish 등)이나\n 전체 경로를 작성하세요." },
  "terminal.rows": { kind: "count", label: "터미널 높이", unit: "줄", hint: "터미널 사이즈 고정 높이" },
  "terminal.fontSize": { kind: "count", label: "터미널 글자 크기", unit: "px", hint: "터미널 화면의 글자 크기\n 핀치줌 또는 Ctrl+스크롤 조정" },
  "terminal.lineHeight": { kind: "count", label: "터미널 줄 높이", unit: "%", hint: "글자 크기에 대한 줄 높이 비율" },
  "notifications.quotaReset": { kind: "toggle", label: "한도 리셋 알림", choices: OFF_ON, hint: "사용 한도가 초기화될 때 알림 받기" },
  "notifications.taskComplete": { kind: "toggle", label: "작업 완료 알림", choices: OFF_ON, hint: "노드에 알림 설정된 에이전트 작업완료 시" },
  "notifications.waitingOnUser": { kind: "toggle", label: "응답 대기 알림", choices: OFF_ON, hint: "권한 요청이나 질문이 오면 알림 받기" },
  "notifications.quietHours": { kind: "toggle", label: "방해 금지 시간", choices: OFF_ON, hint: "설정 시간대에는 알림이 차단됩니다." },
  "notifications.quietStart": { kind: "count", label: "방해 금지 시작", time: true, hint: "데스크톱 시각으로 이 시간부터는 알림을 보내지 않아요.", when: "notifications.quietHours" },
  "notifications.quietEnd": { kind: "count", label: "방해 금지 종료", time: true, hint: "데스크톱 시각으로 이 시간부터 알림을 다시 보내요.", when: "notifications.quietHours" },
  "notifications.agentIgnoresQuiet": { kind: "toggle", label: "에이전트 알림은 방해 금지 무시", choices: OFF_ON, hint: "에이전트가 xhana notify로 보낸 알림은 방해 금지 시간에도 보냅니다.", when: "notifications.quietHours" },
} as const satisfies Record<string, Spec>;

export type SettingKey = keyof typeof SPECS;
type ValueOf<K extends Spec["kind"]> =
  K extends "toggle" ? boolean : K extends "count" ? number : K extends "choice" | "text" ? string : Record<string, string>;
/** 키마다 값의 타입. 에이전트별 값은 에이전트 키 → 낱말(""은 기본값). */
export type SettingValues = { [K in SettingKey]: ValueOf<(typeof SPECS)[K]["kind"]> };

export type Group = { title: string; icon: DialogIcon; keys: readonly SettingKey[] };

/** 설정 창의 하위 섹션 분류. 순서는 키가 서는 순서다. 어떤 탭에 어느 하위 섹션이 묶이는지는
 * 설정 창 설계도(interactions/dialogs/settings.ts)가 정한다. 에이전트별 키는 분류에 없다. */
export const GROUPS = {
  app: { title: "앱", icon: "refresh", keys: ["app.autostart", "links.webInBrowser"] },
  appearance: { title: "언어 및 화면", icon: "settings", keys: ["language", "appearance.theme", "appearance.textSize", "appearance.highContrast", "appearance.reduceMotion"] },
  terminal: { title: "터미널", icon: "terminal", keys: ["terminal.shell", "terminal.rows", "terminal.fontSize", "terminal.lineHeight"] },
  git: { title: "Git", icon: "refresh", keys: ["git.autoFetch", "git.autoFetchMinutes"] },
  chatHistory: { title: "기록", icon: "chat", keys: ["chat.historyLines"] },
  chatMeta: { title: "응답 정보 표시", icon: "chat", keys: ["chat.showInputTokens", "chat.showOutputTokens", "chat.showCacheHit", "chat.showTimestamp"] },
  chatFold: {
    title: "도구 표시 기본값", icon: "chat",
    keys: ["chat.foldThought", "chat.foldRead", "chat.foldSearch", "chat.foldEdit", "chat.foldExecute", "chat.foldOther"],
  },
  chatSession: { title: "세션 동작", icon: "chat", keys: ["chat.peersAfterIdle"] },
  /** 계정을 여럿 둔 에이전트가 있을 때만 선다. */
  relay: { title: "릴레이", icon: "agent", keys: ["agents.relay", "agents.relaySession", "agents.relayTurns"] },
  usage: { title: "사용량", icon: "usage", keys: ["usage.showUsed", "usage.autoPoll", "usage.activePollMinutes", "usage.idlePollMinutes"] },
  notifyKinds: { title: "알림 종류", icon: "notify", keys: ["notifications.quotaReset", "notifications.taskComplete", "notifications.waitingOnUser"] },
  notifyQuiet: { title: "방해 금지 시간", icon: "notify", keys: ["notifications.quietHours", "notifications.quietStart", "notifications.quietEnd", "notifications.agentIgnoresQuiet"] },
} as const satisfies Record<string, Group>;

export type GroupId = keyof typeof GROUPS;
