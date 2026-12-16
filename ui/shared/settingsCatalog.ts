import type { SettingKey } from "../services/settings";
import type { DialogIcon } from "./interactions/dialog";

/** One row on the settings screen (interactions/dialogs builds its field). Limits and defaults are the backend's (core/policy KEYS). */
export type Row = {
  key: SettingKey;
  label: string;
  hint: string;
  /** Count rows: the unit after the number. */
  unit?: string;
  /** Toggle rows: the two choices, false first. */
  choices?: [string, string];
  /** Count rows shown as named steps instead of a number: one name per value, from the rule's min. */
  steps?: string[];
  /** Count rows storing minutes from midnight (0..1439), shown as HH:MM / 2-column roller. */
  time?: boolean;
};
export type Group = { id: string; title: string; icon: DialogIcon; rows: Row[] };

/** The screen's sections in order. A new setting gets its row here once core/policy has its key. */
export const GROUPS: Group[] = [
  {
    id: "appearance",
    title: "화면 및 접근성",
    icon: "text-size",
    rows: [
      {
        key: "appearance.textSize",
        label: "글자 크기",
        steps: ["작게", "보통", "크게", "매우 크게"],
        hint: "버튼과 입력란, 안내 문구의 글자와 아이콘 크기를 정해요.",
      },
      {
        key: "appearance.highContrast",
        label: "대비",
        choices: ["기본", "높게"],
        hint: "컨트롤의 윤곽과 글자를 선명하게 표시해요.",
      },
      {
        key: "appearance.reduceMotion",
        label: "애니메이션 감소",
        choices: ["끔", "켬"],
        hint: "화면 전환과 버튼 효과를 줄여요.",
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
        hint: "세션마다 채팅 기록을 이만큼 보관하고, 넘으면 오래된 줄부터 버려요.",
      },
      {
        key: "chat.showInputTokens",
        label: "입력 토큰 표시",
        choices: ["끔", "켬"],
        hint: "각 응답 아래에 입력 토큰 수를 표시해요.",
      },
      {
        key: "chat.showOutputTokens",
        label: "출력 토큰 표시",
        choices: ["끔", "켬"],
        hint: "각 응답 아래에 출력 토큰 수를 표시해요.",
      },
      {
        key: "chat.showCacheHit",
        label: "캐시 적중률 표시",
        choices: ["끔", "켬"],
        hint: "각 응답 아래에 프롬프트 캐시 적중률을 표시해요.",
      },
      {
        key: "chat.showTimestamp",
        label: "응답 시간 표시",
        choices: ["끔", "켬"],
        hint: "각 응답 아래에 응답 시각을 표시해요. 마지막 응답 시각은 항상 표시돼요.",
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
        key: "usage.activePollMinutes",
        label: "활성 시 조회 주기",
        unit: "분",
        hint: "사용자가 활동 중일 때 에이전트 사용량을 자동으로 다시 조회하는 간격이에요.",
      },
      {
        key: "usage.idlePollMinutes",
        label: "비활성 시 조회 주기",
        unit: "분",
        hint: "사용자 활동이 없을 때 에이전트 사용량을 자동으로 다시 조회하는 간격이에요.",
      },
    ],
  },
  {
    id: "terminal",
    title: "터미널",
    icon: "terminal",
    rows: [
      {
        key: "terminal.columns",
        label: "터미널 폭",
        unit: "칸",
        hint: "백그라운드 터미널 사이즈 고정 폭",
      },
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
        hint: "터미널 화면의 글자 크기예요. 앱 전체 글자 크기와 따로 정해요.",
      },
      {
        key: "terminal.lineHeight",
        label: "터미널 줄 높이",
        unit: "%",
        hint: "글자 크기에 대한 줄 높이 비율이에요. 표나 상자 선이 끊겨 보이면 줄이고, 겹쳐 보이면 늘려 주세요.",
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
    hint: "사용 한도가 초기화될 때 알림을 받아요.",
  },
  {
    key: "notifications.taskComplete",
    label: "작업 완료 알림",
    choices: ["끔", "켬"],
    hint: "에이전트 작업이 완료되면 알림을 받아요.",
  },
  {
    key: "notifications.quietHours",
    label: "방해 금지 시간",
    choices: ["끔", "켬"],
    hint: "설정한 현지 시간대에는 알림을 보내지 않아요.",
  },
  {
    key: "notifications.quietStart",
    label: "방해 금지 시작",
    time: true,
    hint: "현지 시각 기준 시작 시각(예: 22:00)이에요.",
  },
  {
    key: "notifications.quietEnd",
    label: "방해 금지 종료",
    time: true,
    hint: "현지 시각 기준 종료 시각(예: 08:00)이에요.",
  },
];
