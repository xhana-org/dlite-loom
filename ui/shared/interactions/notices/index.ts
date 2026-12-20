import { createSignal } from "solid-js";
import { NOTICE_SLOTS, type NoticeMode, type NoticeSlot, type NoticeTone } from "./specs.ts";

export { NOTICE_SLOTS };
export type { NoticeMode, NoticeSlot, NoticeTone };

// 알림 기계장치 — 앱의 모든 알림 데이터를 한 곳에서 관리한다.
// 자리 선언은 specs.ts, 그리는 쪽은 shared/components/NoticeSlot.tsx 하나뿐이다.
// 호출부(책임 모듈)는 postNotice / clearNotice만 부르고, 어디에 어떤 모양으로 뜰지는 슬롯 표가 정한다.

export interface NoticeAction {
  label: string;
  run: () => void;
  disabled?: boolean;
}

export interface NoticeInput {
  slot: NoticeSlot;
  /** 탭 등 같은 슬롯을 여러 인스턴스가 공유할 때 구분하는 키. */
  scope?: string;
  /** 같은 자리에서 이전 알림을 대체할 때 쓰는 키(기본 "default"). */
  id?: string;
  tone?: NoticeTone;
  /** 기본으로 보이는 짧은 1줄 요약. */
  summary: string;
  /** 있을 때만 '자세히' 링크로 펼쳐서 확인하는 상세 내용. */
  detail?: string;
  /** 필요 시 액션 버튼 1개(예: 다시 연결). */
  action?: NoticeAction;
  /** 닫기 버튼 표시 여부(기본 true). */
  dismissible?: boolean;
  /** 슬롯 기본값 대신 자동 닫힘 시간을 지정하거나 0으로 끌 수 있다. */
  autoDismissMs?: number;
}

export interface NoticeEntry {
  key: string;
  id: string;
  slot: NoticeSlot;
  scope?: string;
  tone: NoticeTone;
  summary: string;
  detail?: string;
  action?: NoticeAction;
  dismissible: boolean;
  autoDismissMs?: number;
}

const slotKey = (slot: NoticeSlot, scope?: string) => (scope ? `${slot}:${scope}` : slot);

let store: Record<string, NoticeEntry> = {};
const [entries, setEntries] = createSignal<Record<string, NoticeEntry>>(store);
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const paused = new Set<string>();

function stopTimer(key: string) {
  const timer = timers.get(key);
  if (timer !== undefined) {
    clearTimeout(timer);
    timers.delete(key);
  }
}

function scheduleDismiss(entry: NoticeEntry) {
  stopTimer(entry.key);
  if (paused.has(entry.key) || entry.action) return;
  const ms = entry.autoDismissMs;
  if (!ms || ms <= 0) return;
  timers.set(entry.key, setTimeout(() => {
    timers.delete(entry.key);
    clearNotice(entry.slot, entry.scope, entry.id);
  }, ms));
}

/** 슬롯(+스코프)에 알림을 올린다. 같은 자리에 이미 알림이 있으면 교체한다. */
export function postNotice(input: NoticeInput) {
  const summary = input.summary.trim();
  if (!summary) {
    clearNotice(input.slot, input.scope, input.id);
    return;
  }
  const spec = NOTICE_SLOTS[input.slot];
  const key = slotKey(input.slot, input.scope);
  const autoDismissMs = input.autoDismissMs !== undefined
    ? (input.autoDismissMs > 0 ? input.autoDismissMs : undefined)
    : ("autoDismissMs" in spec ? spec.autoDismissMs : undefined);
  const entry: NoticeEntry = {
    key,
    id: input.id ?? "default",
    slot: input.slot,
    scope: input.scope,
    tone: input.tone ?? "info",
    summary,
    detail: input.detail?.trim() || undefined,
    action: input.action,
    dismissible: input.dismissible ?? true,
    autoDismissMs,
  };
  paused.delete(key);
  store = { ...store, [key]: entry };
  setEntries(() => store);
  scheduleDismiss(entry);
}

/** 슬롯(+스코프)의 알림을 내린다. id를 주면 그 id일 때만 내린다. */
export function clearNotice(slot: NoticeSlot, scope?: string, id?: string) {
  const key = slotKey(slot, scope);
  const current = store[key];
  if (!current) return;
  if (id && current.id !== id) return;
  stopTimer(key);
  paused.delete(key);
  const next = { ...store };
  delete next[key];
  store = next;
  setEntries(() => store);
}

/** 사용자가 상세를 펼쳤을 때 자동 닫힘을 멈추고, 접으면 다시 시작한다. */
export function pauseNotice(slot: NoticeSlot, scope: string | undefined, hold: boolean) {
  const key = slotKey(slot, scope);
  if (hold) {
    paused.add(key);
    stopTimer(key);
  } else {
    paused.delete(key);
    const current = store[key];
    if (current) scheduleDismiss(current);
  }
}

/** 특정 슬롯(+스코프)에 지금 걸려 있는 알림을 읽는다. */
export function noticeFor(slot: NoticeSlot, scope?: string): NoticeEntry | undefined {
  entries();
  return store[slotKey(slot, scope)];
}

/** 테스트 격리용: 모든 알림과 타이머를 비운다. */
export function resetNotices() {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  paused.clear();
  store = {};
  setEntries(() => store);
}
