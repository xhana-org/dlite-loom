import Bot from "@lucide/solid/icons/bot";
import Cpu from "@lucide/solid/icons/cpu";
import FileCode from "@lucide/solid/icons/file-code";
import GitCommitHorizontal from "@lucide/solid/icons/git-commit-horizontal";
import Layers from "@lucide/solid/icons/layers";
import ShieldCheck from "@lucide/solid/icons/shield-check";
import Sparkles from "@lucide/solid/icons/sparkles";
import Split from "@lucide/solid/icons/split";
import Terminal from "@lucide/solid/icons/terminal";
import WandSparkles from "@lucide/solid/icons/wand-sparkles";
import Workflow from "@lucide/solid/icons/workflow";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import * as css from "./NodeCarousel.css";

type CatalogKind = "skill" | "node";
type Filter = "all" | CatalogKind;

type CatalogItem = {
  id: string;
  kind: CatalogKind;
  name: string;
  desc: string;
  tag: string;
  icon: () => JSX.Element;
};

/** Temporary dummy catalog for rolling through skills and nodes in the Node sidebar. */
const DUMMY_ITEMS: readonly CatalogItem[] = [
  { id: "skill-review", kind: "skill", name: "Code Review", desc: "변경점 정적 리뷰 및 위험 탐지", tag: "skill/review", icon: () => <ShieldCheck aria-hidden="true" /> },
  { id: "node-prompt", kind: "node", name: "Prompt Node", desc: "역할 프롬프트 실행 블록", tag: "node/prompt", icon: () => <Sparkles aria-hidden="true" /> },
  { id: "skill-commit", kind: "skill", name: "Git Commit", desc: "스테이징 요약 및 커밋 메시지 생성", tag: "skill/git", icon: () => <GitCommitHorizontal aria-hidden="true" /> },
  { id: "node-router", kind: "node", name: "Router Node", desc: "조건 분기 및 경로 선택", tag: "node/router", icon: () => <Split aria-hidden="true" /> },
  { id: "skill-refactor", kind: "skill", name: "Refactor", desc: "구조 정리 및 중복 제거", tag: "skill/code", icon: () => <WandSparkles aria-hidden="true" /> },
  { id: "node-agent", kind: "node", name: "Agent Worker", desc: "하위 워커 에이전트 위임", tag: "node/worker", icon: () => <Bot aria-hidden="true" /> },
  { id: "skill-test", kind: "skill", name: "Test Writer", desc: "회귀 테스트 자동 작성", tag: "skill/qa", icon: () => <FileCode aria-hidden="true" /> },
  { id: "node-shell", kind: "node", name: "Shell Step", desc: "빌드·검증 명령 실행 노드", tag: "node/exec", icon: () => <Terminal aria-hidden="true" /> },
  { id: "skill-polish", kind: "skill", name: "UI Polish", desc: "레이아웃·모션 디테일 보정", tag: "skill/ui", icon: () => <Layers aria-hidden="true" /> },
  { id: "node-merge", kind: "node", name: "Aggregator", desc: "병렬 결과 취합 및 요약", tag: "node/merge", icon: () => <Cpu aria-hidden="true" /> },
];

const FILTERS: readonly { id: Filter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "skill", label: "스킬" },
  { id: "node", label: "노드" },
];

/**
 * Rolling vertical drum carousel for browsing Skills & Nodes in the Node sidebar.
 * Currently backed by dummy items.
 */
export function NodeCarousel() {
  const [filter, setFilter] = createSignal<Filter>("all");
  const [activeIndex, setActiveIndex] = createSignal(0);
  let drumEl: HTMLDivElement | undefined;
  let raf: number | undefined;

  const items = createMemo(() => {
    const f = filter();
    return f === "all" ? DUMMY_ITEMS : DUMMY_ITEMS.filter(item => item.kind === f);
  }, { name: "NodeCarousel.items" });

  const focused = createMemo(() => items()[activeIndex()] ?? items()[0], { name: "NodeCarousel.focused" });

  function updateRollVisuals() {
    if (!drumEl) return;
    const center = drumEl.scrollTop + drumEl.clientHeight / 2;
    const children = Array.from(drumEl.children) as HTMLElement[];
    if (!children.length) return;
    let nearest = 0;
    let bestDist = Infinity;
    const span = Math.max(1, drumEl.clientHeight * 0.5);
    for (let i = 0; i < children.length; i++) {
      const el = children[i]!;
      const mid = el.offsetTop + el.offsetHeight / 2;
      const dist = Math.abs(mid - center);
      if (dist < bestDist) { bestDist = dist; nearest = i; }
      const ratio = Math.min(1, dist / span);
      const scale = 1 - ratio * 0.12;
      const opacity = 1 - ratio * 0.58;
      el.style.setProperty("--roll-scale", scale.toFixed(3));
      el.style.setProperty("--roll-opacity", opacity.toFixed(3));
    }
    setActiveIndex(() => nearest);
  }

  function scheduleVisuals() {
    if (raf !== undefined) return;
    raf = requestAnimationFrame(() => {
      raf = undefined;
      updateRollVisuals();
    });
  }

  function rollTo(index: number, smooth = true) {
    const list = items();
    if (!drumEl || !list.length) return;
    const clamped = Math.max(0, Math.min(list.length - 1, index));
    const rowH = drumEl.firstElementChild?.getBoundingClientRect().height ?? 0;
    if (!rowH) return;
    drumEl.scrollTo({ top: clamped * rowH, behavior: smooth ? "smooth" : "auto" });
    setActiveIndex(() => clamped);
  }

  onSettled(() => {
    if (!drumEl) return;
    const observer = new ResizeObserver(() => updateRollVisuals());
    observer.observe(drumEl);
    return () => observer.disconnect();
  });

  createEffect(() => filter(), () => {
    setActiveIndex(() => 0);
    requestAnimationFrame(() => {
      drumEl?.scrollTo({ top: 0, behavior: "auto" });
      updateRollVisuals();
    });
  });

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); rollTo(activeIndex() + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); rollTo(activeIndex() - 1); }
    else if (e.key === "Home") { e.preventDefault(); rollTo(0); }
    else if (e.key === "End") { e.preventDefault(); rollTo(items().length - 1); }
  }

  return (
    <section class={css.panel} aria-label="스킬 및 노드 탐색">
      <div class={css.header}>
        <span class={css.heading}>
          <Workflow aria-hidden="true" />
          <span>Catalog</span>
        </span>
        <div class={css.filters} role="group" aria-label="카테고리 필터">
          <For each={FILTERS}>{f => (
            <button
              type="button"
              class={css.filterBtn}
              aria-pressed={filter() === f.id ? "true" : "false"}
              onClick={() => setFilter(() => f.id)}
            >
              {f.label}
            </button>
          )}</For>
        </div>
      </div>

      <div class={css.drumWrap}>
        <div
          ref={el => { drumEl = el; requestAnimationFrame(updateRollVisuals); }}
          class={css.drum}
          role="listbox"
          tabindex={0}
          aria-label="스킬 및 노드 롤러"
          onScroll={scheduleVisuals}
          onKeyDown={onKeyDown}
        >
          <For each={items()} keyed={item => item.id}>{(item, idx) => (
            <button
              type="button"
              role="option"
              class={css.card}
              aria-selected={activeIndex() === idx() ? "true" : "false"}
              onClick={() => rollTo(idx())}
            >
              <span class={css.iconBox} data-kind={item().kind}>{item().icon()}</span>
              <span class={css.cardBody}>
                <span class={css.cardTop}>
                  <span class={css.cardName}>{item().name}</span>
                  <span class={css.badge} data-kind={item().kind}>
                    {item().kind === "skill" ? "SKILL" : "NODE"}
                  </span>
                </span>
                <span class={css.cardDesc}>{item().desc}</span>
              </span>
            </button>
          )}</For>
        </div>
      </div>

      <Show when={focused()}>{item => (
        <div class={css.preview}>
          <span class={css.previewTag}>{item().tag}</span>
          <span>{activeIndex() + 1} / {items().length}</span>
        </div>
      )}</Show>
    </section>
  );
}
