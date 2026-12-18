import type { SettingKey } from "../services/settings";
import type { DialogIcon } from "./interactions/dialog";

/** One row on the settings screen (interactions/dialogs builds its field). Limits and defaults are the backend's (core/policy KEYS). */
export type Row = {
  key: SettingKey;
  label: string;
  hint: string;
  /** Count rows: the unit after the number. */
  unit?: string;
  /** Toggle rows: the two choices, false first. Choice rows: one name per word, in the rule's order. */
  choices?: string[];
  /** Count rows shown as named steps instead of a number: one name per value, from the rule's min. */
  steps?: string[];
  /** Count rows storing minutes from midnight (0..1439), shown as HH:MM / 2-column roller. */
  time?: boolean;
};
export type Group = { id: string; title: string; icon: DialogIcon; rows: Row[] };

/** The screen's sections in order. A new setting gets its row here once core/policy has its key. */
export const GROUPS: Group[] = [
  {
    id: "general",
    title: "일반",
    icon: "settings",
    rows: [
      {
        key: "language",
        label: "언어",
        choices: ["한국어", "English"],
        hint: "새 파이프라인을 이 언어의 기본 구성으로 시작",
      },
    ],
  },
  {
    id: "appearance",
    title: "화면 및 접근성",
    icon: "text-size",
    rows: [
      {
        key: "appearance.textSize",
        label: "글자 크기",
        steps: ["작게", "보통", "크게", "매우 크게"],
        hint: "글자와 아이콘 크기 변경",
      },
      {
        key: "appearance.highContrast",
        label: "대비",
        choices: ["기본", "높게"],
        hint: "글자를 선명하게 표시",
      },
      {
        key: "appearance.reduceMotion",
        label: "애니메이션 감소",
        choices: ["끔", "켬"],
        hint: "화면 전환과 버튼 효과 감소",
      },
    ],
  },
  {
    id: "chat",
    title: "채팅",
    icon: "chat",
    rows: [
      {
        key: "chat.historyLines",
        label: "기록 보관 줄 수",
        unit: "줄",
        hint: "세션마다 채팅 기록을 이만큼 보관",
      },
      {
        key: "chat.showInputTokens",
        label: "입력 토큰 표시",
        choices: ["끔", "켬"],
        hint: "각 응답 아래에 입력 토큰 수 표시",
      },
      {
        key: "chat.showOutputTokens",
        label: "출력 토큰 표시",
        choices: ["끔", "켬"],
        hint: "각 응답 아래에 출력 토큰 수 표시",
      },
      {
        key: "chat.showCacheHit",
        label: "캐시 적중률 표시",
        choices: ["끔", "켬"],
        hint: "각 응답 아래에 KV캐시 적중률 표시",
      },
      {
        key: "chat.showTimestamp",
        label: "응답 시간 표시",
        choices: ["끔", "켬"],
        hint: "각 응답 아래에 응답 시각 표시",
      },
      {
        key: "chat.foldThought",
        label: "생각 표시",
        choices: ["펼치기", "접기"],
        hint: "에이전트의 생각 과정을 접어서 표시하거나 바로 펼침",
      },
      {
        key: "chat.foldRead",
        label: "읽기 도구 표시",
        choices: ["펼치기", "접기"],
        hint: "파일·스킬 읽기 도구 호출의 펼침 설정",
      },
      {
        key: "chat.foldSearch",
        label: "검색 도구 표시",
        choices: ["펼치기", "접기"],
        hint: "파일·내용 검색 도구 호출의 펼침 설정",
      },
      {
        key: "chat.foldEdit",
        label: "수정 도구 표시",
        choices: ["펼치기", "접기"],
        hint: "파일 수정·diff 도구 호출의 펼침 설정",
      },
      {
        key: "chat.foldExecute",
        label: "실행 도구 표시",
        choices: ["펼치기", "접기"],
        hint: "명령 실행 도구 호출의 펼침 설정",
      },
      {
        key: "chat.foldOther",
        label: "기타 도구 표시",
        choices: ["펼치기", "접기"],
        hint: "기타 도구 호출의 펼침 설정",
      },
      {
        key: "links.webInBrowser",
        label: "웹 링크 열기",
        choices: ["인앱 프리뷰", "기본 브라우저"],
        hint: "웹주소 클릭시 브라우저 열리는 설정, Ctrl+클릭은 반대",
      },
    ],
  },
  {
    id: "usage",
    title: "사용량",
    icon: "usage",
    rows: [
      {
        key: "usage.showUsed",
        label: "표시 방식",
        choices: ["남음", "사용됨"],
        hint: "사용량 표시 설정",
      },
      {
        key: "usage.autoPoll",
        label: "자동 조회",
        choices: ["끔", "켬"],
        hint: "에이전트 사용량을 주기적으로 자동 조회",
      },
      {
        key: "usage.activePollMinutes",
        label: "활성 시 조회 주기",
        unit: "분",
        hint: "활동 중일 때 사용량 조회 간격",
      },
      {
        key: "usage.idlePollMinutes",
        label: "비활성 시 조회 주기",
        unit: "분",
        hint: "활동이 없을 때 사용량 조회 간격",
      },
    ],
  },
  {
    id: "terminal",
    title: "터미널",
    icon: "terminal",
    rows: [
      {
        key: "terminal.rows",
        label: "터미널 높이",
        unit: "줄",
        hint: "백그라운드 터미널 사이즈 고정 높이",
      },
      {
        key: "terminal.fontSize",
        label: "터미널 글자 크기",
        unit: "px",
        hint: "터미널 화면의 글자 크기",
      },
      {
        key: "terminal.lineHeight",
        label: "터미널 줄 높이",
        unit: "%",
        hint: "글자 크기에 대한 줄 높이 비율",
      },
    ],
  },
];

/** Policy-backed notification rows shown inside the Settings dialog's notification section. */
export const NOTIFICATION_ROWS: Row[] = [
  {
    key: "notifications.quotaReset",
    label: "한도 리셋 알림",
    choices: ["끔", "켬"],
    hint: "사용 한도가 초기화될 때 알림 받기",
  },
  {
    key: "notifications.taskComplete",
    label: "작업 완료 알림",
    choices: ["끔", "켬"],
    hint: "턴이 끝나면 알림 받기(역할은 작업 완료 알림을 켠 것만)",
  },
  {
    key: "notifications.waitingOnUser",
    label: "응답 대기 알림",
    choices: ["끔", "켬"],
    hint: "권한 요청이나 질문이 오면 알림 받기",
  },
  {
    key: "notifications.quietHours",
    label: "방해 금지 시간",
    choices: ["끔", "켬"],
    hint: "설정한 시간대에는 알림을 보내지 않아요.",
  },
  {
    key: "notifications.quietStart",
    label: "방해 금지 시작",
    time: true,
    hint: "이 시간부터는 알림을 보내지 않아요.",
  },
  {
    key: "notifications.quietEnd",
    label: "방해 금지 종료",
    time: true,
    hint: "이 시간부터 알림을 다시 보내요.",
  },
];
