import { createSignal } from "solid-js";

// 위→아래 당겨서 새로고침/재시도 기계장치 — 앱 전역에 오버레이 하나(PullRefresh.tsx)만 두고,
// 활성 화면이나 상태가 registerPullRefresh(handler)로 동작을 꽂는다.
// 내부 스크롤 요소가 최상단(scrollTop <= 0)일 때만 이벤트를 소비한다.

export type PullRefreshHandler = () => Promise<void> | void;
/** host: 연결 복구 등 전역 1순위 · screen: 연결 정상 시 실행되는 활성 영역별 2순위. */
export type PullRefreshPriority = "host" | "screen";

/** Damped pull distance (px) at which releasing triggers refresh. */
export const PULL_THRESHOLD = 64;
/** Asymptotic maximum visual travel (px) under rubber-band damping. */
export const PULL_MAX = 96;
const DAMP_K = 75;
const SLOP = 12;

/** Rubber-band curve mapping raw downward finger travel to visual offset. */
export function dampPull(rawDy: number): number {
  if (rawDy <= 0) return 0;
  return (PULL_MAX * rawDy) / (rawDy + DAMP_K);
}

/** A surface owns a downward pull only when no interactive control claims it and every scrollable ancestor is at top. */
export function canPullDownFrom(e: TouchEvent, surface: Element | null | undefined): boolean {
  if (!surface || e.touches.length !== 1 || !window.getSelection()?.isCollapsed) return false;
  for (const node of e.composedPath()) {
    if (node === surface) return true;
    if (!(node instanceof Element)) continue;
    if (node.hasAttribute?.("data-pull-through")) {
      if ("selectionStart" in node && "selectionEnd" in node
        && typeof node.selectionStart === "number" && typeof node.selectionEnd === "number"
        && node.selectionStart !== node.selectionEnd) return false;
      if (node instanceof HTMLElement && node.scrollTop > 0) return false;
      continue;
    }
    if (node.matches("dialog,[role=dialog],[role=menu],input,textarea,select,canvas,[data-gesture]")) return false;
    if (node instanceof HTMLElement && (node.isContentEditable || node.scrollTop > 0)) return false;
  }
  return false;
}

export interface PullDownCallbacks {
  move: (offset: number, ready: boolean) => void;
  release: (triggered: boolean) => void;
}

/**
 * Follows one finger that leaves the slop mostly downward (`dy >= |dx| * 1.5`).
 * Any sideways or upward first movement leaves the touch alone for scrolling or drawer drags.
 */
export function followPullDown(start: TouchEvent, pull: PullDownCallbacks) {
  const origin = start.touches[0]!;
  let state: "waiting" | "pulling" | "ignored" = "waiting";
  let ready = false;

  return {
    move(e: TouchEvent) {
      if (state === "ignored") return;
      const touch = Array.from(e.touches).find(t => t.identifier === origin.identifier);
      if (!touch || e.touches.length !== 1) {
        if (state === "pulling") pull.release(false);
        state = "ignored";
        return;
      }
      const dx = touch.clientX - origin.clientX;
      const dy = touch.clientY - origin.clientY;
      if (state === "waiting") {
        if (Math.hypot(dx, dy) < SLOP) return;
        state = dy > 0 && dy >= Math.abs(dx) * 1.5 ? "pulling" : "ignored";
        if (state === "ignored") return;
      }
      const offset = dampPull(dy - SLOP);
      ready = offset >= PULL_THRESHOLD;
      pull.move(offset, ready);
    },
    /** True when the drag consumed the touch. */
    end(e: TouchEvent) {
      if (state !== "pulling") return false;
      state = "ignored";
      pull.release(e.type === "touchend" && ready);
      return true;
    },
  };
}

// ── 중앙 핸들러 레지스트리 ────────────────────────────────────────────────────

let hostHandlers: PullRefreshHandler[] = [];
let screenHandlers: PullRefreshHandler[] = [];
const [activeCount, setActiveCount] = createSignal(0);
const [peekSeq, setPeekSeq] = createSignal(0);

function syncCount() {
  setActiveCount(() => hostHandlers.length + screenHandlers.length);
}

/** 활성 화면/상태의 리프레시 핸들러를 등록한다. host 우선순위가 항상 screen보다 먼저 실행된다. */
export function registerPullRefresh(handler: PullRefreshHandler, priority: PullRefreshPriority = "screen"): () => void {
  if (priority === "host") hostHandlers = [...hostHandlers, handler];
  else screenHandlers = [...screenHandlers, handler];
  syncCount();
  return () => {
    if (priority === "host") hostHandlers = hostHandlers.filter(h => h !== handler);
    else screenHandlers = screenHandlers.filter(h => h !== handler);
    syncCount();
  };
}

/** 현재 등록된 리프레시 핸들러가 있는지. */
export function hasPullRefresh(): boolean {
  activeCount();
  return hostHandlers.length > 0 || screenHandlers.length > 0;
}

/** 호스트 우선(1순위) → 활성 영역(2순위) 순으로 최상단 핸들러를 실행한다. */
export async function runPullRefresh(): Promise<void> {
  const current = hostHandlers[hostHandlers.length - 1] ?? screenHandlers[screenHandlers.length - 1];
  if (!current) return;
  await current();
}

/** 상단 인디케이터를 아래로 살짝 통통 내려왔다 복귀시켜 당겨서 재시도 가능함을 알린다. */
export function peekPullRefresh() {
  setPeekSeq(n => n + 1);
}

/** PullRefresh 컴포넌트가 구독하는 peek 트리거 시퀀스. */
export const pullRefreshPeekSeq = peekSeq;

/** 테스트 격리용. */
export function resetPullRefresh() {
  hostHandlers = [];
  screenHandlers = [];
  setActiveCount(() => 0);
  setPeekSeq(() => 0);
}
