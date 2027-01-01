import { createSignal } from "solid-js";

// 다이얼로그 기계장치 — 화면에 다이얼로그 하나만 띄우는 창구와, 껍데기(dialog/Dialog.tsx)가
// 그리는 항목 모양. 어느 다이얼로그에 무엇이 서는지는 dialogs/index.ts, 항목 정의는 dialogs/items.ts.

/** 버튼. 머리줄·섹션 머리·아래 줄 어디에나 선다. */
export interface DialogButton {
  kind: "button";
  id: string;
  label: string;
  run: () => void;
  disabled?: boolean;
  /** 둘 중 하나 고르기처럼 눌린 상태를 보이는 버튼. */
  pressed?: boolean;
  /** 아래 줄의 주 동작(만들기 등). */
  primary?: boolean;
  /** 삭제·해제 등 주의가 필요한 동작. */
  danger?: boolean;
  /** 있으면 그림을 그린다 — showLabel이 없으면 둥근 아이콘 버튼(label은 읽어 주는 이름), 있으면 아이콘+글 버튼. */
  icon?: DialogIcon;
  /** icon과 함께 글(label)도 버튼 안에 표시한다. */
  showLabel?: boolean;
  /** 아이콘 버튼의 강조 색조(예: 한도 15% 미만 알림 아이콘). */
  tone?: "emphasis";
  /** 아이콘 버튼이 작업 중일 때 회전 표시. */
  spinning?: boolean;
  title?: string;
}

/** 몇 개 중 하나 — 붙은 버튼 묶음으로 그린다. 켬/끔도 이것이다. */
export interface ChoiceField {
  kind: "choice";
  id: string;
  label: string;
  hint?: string;
  /** true면 이름 줄(Labeled) 없이 슬라이드 토글만 그린다(머리줄 등). */
  inline?: boolean;
  options: readonly { value: string; label: string }[];
  value: string;
  pick: (value: string) => void;
}

/** 긴 목록에서 하나 — 드롭다운으로 그린다. 고른 항목의 설명은 hint 자리에 뜬다. */
export interface SelectField {
  kind: "select";
  id: string;
  label: string;
  hint?: string;
  options: readonly { value: string; label: string; hint?: string }[];
  value: string;
  pick: (value: string) => void;
  disabled?: boolean;
}

/** 평평한 `< 항목 >` 선택기 — 방향키·화살표 클릭·스와이프로 순환한다. */
export interface CycleField {
  kind: "cycle";
  id: string;
  label: string;
  hint?: string;
  /** true면 이름 줄(Labeled) 없이 선택기만 그린다(머리줄 등). */
  inline?: boolean;
  options: readonly { value: string; label: string; hint?: string }[];
  value: string;
  pick: (value: string) => void;
  disabled?: boolean;
}

/** 끔/켬 이진 스위치 — 매트릭스 스타일 토글로 그린다. */
export interface SwitchField {
  kind: "switch";
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  /** 토글 옆 상태 표시(기본값: Off / On). */
  offLabel?: string;
  onLabel?: string;
  disabled?: boolean;
  toggle: (checked: boolean) => void;
  /** 토글 왼쪽에 붙는 작은 동작 버튼(직접 넣은 항목 삭제 등). */
  action?: DialogButton;
}

/** 범위가 있는 정수. 범위 밖이나 정수가 아닌 입력은 껍데기가 되돌리고 범위를 붉게 보인다. */
export interface CountField {
  kind: "count";
  id: string;
  label: string;
  hint?: string;
  unit?: string;
  min: number;
  max: number;
  /** '기본값' 버튼이 넣는 값. */
  fallback: number;
  value: number;
  save: (value: number) => void;
}

/** 시각(자정 기준 분 0~1439). 데스크탑은 HH:MM 입력, 모바일은 2단 롤러. */
export interface TimeField {
  kind: "time";
  id: string;
  label: string;
  hint?: string;
  /** '기본값' 버튼이 넣는 값(분). */
  fallback: number;
  value: number;
  save: (minutes: number) => void;
}

/** 글 한 줄을 받는 칸. 떠날 때나 Enter에 save, Escape는 되돌린다. */
export interface TextField {
  kind: "text";
  id: string;
  label: string;
  hint?: string;
  value: string;
  placeholder?: string;
  save: (value: string) => void;
  /** 있으면 보내는 칸: 입력 칸과 이 이름의 버튼만 한 줄로 선다(label은 읽어 주는 이름, hint는 쓰지 않는다).
   * 버튼이나 Enter에만 save하고 칸을 비운다(떠날 때는 저장하지 않는다). */
  submit?: string;
  disabled?: boolean;
  /** 있으면 찾는 칸: 입력 칸만 한 줄로 서고(label은 읽어 주는 이름), 칠 때마다 이것을 부른다(저장하지 않는다). */
  find?: (text: string) => void;
}

/** 글 한 줄. label이 있으면 다른 칸처럼 이름 옆에 선다(값 대신 안내). */
export interface NoteField {
  kind: "note";
  id: string;
  text: string;
  tone?: "muted" | "warn" | "danger";
  label?: string;
  hint?: string;
  /** 글 앞의 작은 그림과 그 뜻(읽어 주는 이름이자 말풍선). */
  badge?: { icon: DialogIcon; label: string };
  /** 글 오른쪽에 붙는 작은 동작 버튼(QR 링크 복사 등). */
  action?: DialogButton;
}

/** 0~100 막대. */
export interface MeterField {
  kind: "meter";
  id: string;
  label: string;
  percent: number;
  level: "ok" | "warn" | "full";
  /** 막대 아래 작은 글(초기화 시각 등). */
  aside?: string;
  /** 막대 아래 오른쪽 버튼(초기화 알림 받기 등). */
  action?: DialogButton;
}

/** 그림 한 장(주소 QR 등). src는 data: 주소다. */
export interface PictureField {
  kind: "picture";
  id: string;
  src: string;
  alt: string;
}

/** 여러 동작 버튼을 가로 한 줄에 묶어 그린다. */
export interface ActionRowField {
  kind: "actions";
  id: string;
  buttons: DialogButton[];
}

/** none: 알 수 없음. */
export type LedState = "on" | "wait" | "off" | "none";

/** 누르면 고르는 줄: 상태 점, 이름, 값, 오른쪽 버튼. */
export interface RowField {
  kind: "row";
  id: string;
  led: LedState;
  /** 상태 점을 읽어 주는 이름. */
  state: string;
  label: string;
  /** 이름 바로 옆의 흐린 글. */
  sub?: string;
  /** 오른쪽 끝(동작 버튼 왼쪽)의 흐린 글. */
  text: string;
  /** 상태 점 뒤에 서는 프로바이더 로고. */
  provider?: string;
  /** 지금 골라져 있는 줄. */
  current: boolean;
  /** null이면 고를 수 없어 흐리다. */
  run: (() => void) | null;
  action?: DialogButton;
}

export type DialogItem = DialogButton | RowField | ActionRowField | ChoiceField | SelectField | CycleField | SwitchField | CountField | TimeField | TextField | NoteField | MeterField | PictureField;

/** 섹션 머리·목차에 서는 그림 이름 — 그림 자체는 껍데기(dialog/Dialog.tsx)가 고른다. */
export type DialogIcon = "settings" | "close" | "refresh" | "chart" | "text-size" | "chat" | "usage" | "terminal" | "mobile" | "notify" | "agent" | "tailnet" | "direct" | "unlink" | "license" | "sun" | "moon" | "bug" | "trash";

/** 섹션 안의 하위 카드 묶음 — 소제목과 독립 카드로 나뉜다. */
export interface DialogGroup {
  id: string;
  title?: string;
  /** 소제목 앞 작은 그림(연결 경로 등). */
  badge?: { icon: DialogIcon; label: string };
  /** 소제목 앞 프로바이더 로고. */
  provider?: string;
  /** 있으면 소제목 맨 앞에 뒤로 가는 버튼이 선다(목록에서 들어온 자세히 보기). */
  back?: () => void;
  hint?: string;
  /** 소제목 줄 오른쪽 끝에 서는 동작(아이콘 버튼 등). */
  actions?: DialogButton[];
  items: DialogItem[];
}

export interface DialogSection {
  id: string;
  /** 빈 글이면 머리를 그리지 않는다(다이얼로그 제목이 곧 이름일 때). */
  title: string;
  icon?: DialogIcon;
  /** 프로바이더 로고 그림(에이전트 섹션 등). */
  provider?: string;
  /** 제목 옆 흐린 글(조회 시각 등). */
  aside?: string;
  actions?: DialogButton[];
  items: DialogItem[];
  /** 하위 카드로 나누어 그릴 때 사용한다(설정 탭 등). */
  groups?: DialogGroup[];
  /** 항목이 없을 때 보일 글. 없으면 빈 섹션은 조립에서 빠진다. */
  empty?: string;
  /** true면 넓은 화면 목차의 좌하단에 고정한다(예: 오픈소스 라이선스). */
  bottom?: boolean;
  /** 섹션 안에서 쪽을 넘길 때(목록 → 자세히): id가 바뀌면 카드를 새로 그리고, depth가 깊어지면 앞으로, 얕아지면 뒤로 민다.
   * back이 있으면 카드를 오른쪽으로 끌어 놓아 돌아간다(터치). */
  page?: { id: string; depth: number; back?: () => void };
  /** 있으면 내용 없는 목차 항목이다: 누르면 섹션을 보이지 않고 이것을 부른다(예: 제보 시트 열기). */
  run?: () => void;
}

export interface DialogView {
  title: string;
  /** 제목 왼쪽 그림. */
  icon?: DialogIcon;
  /** wide = 왼쪽 목차가 서는 넓은 창, narrow = 한 줄 목록. */
  size: "wide" | "narrow";
  /** 섹션 목차(wide만). */
  nav: boolean;
  /** 제목 옆 붉은 상태 글(저장 실패 등). */
  status?: string;
  header: DialogItem[];
  /** 섹션 위 알림 줄(읽기 실패 등). */
  banner: DialogItem[];
  sections: DialogSection[];
  /** 섹션 순서를 끌어서 바꿀 수 있을 때 호출된다(에이전트 사용량 등). */
  reorderSections?: (order: string[]) => void;
  /** 섹션이 하나도 없을 때 보일 글. */
  empty?: string;
  footer: DialogItem[];
}

export interface OpenDialog {
  id: string;
  /** 처음 열릴 때 고를 섹션 id(wide + nav 창에서). */
  section?: string;
  /** 반응형으로 다시 읽힌다 — 값이 바뀌면 껍데기가 같은 자리 칸을 고쳐 그린다. */
  view: () => DialogView;
}

const [opened, setOpened] = createSignal<OpenDialog | null>(null);

/** 지금 떠 있는 다이얼로그. 그리는 쪽은 dialog/Dialog.tsx 하나뿐이다. */
export const openedDialog = opened;

/** 다이얼로그를 띄운다. 이미 떠 있으면 바꿔 띄운다(한 번에 하나). */
export function openDialog(id: string, view: () => DialogView, section?: string) {
  setOpened(() => ({ id, section, view }));
}

/** 닫는다. id를 주면 그 다이얼로그가 떠 있을 때만 닫는다. */
export function closeDialog(id?: string) {
  setOpened((current) => (id === undefined || current?.id === id ? null : current));
}
