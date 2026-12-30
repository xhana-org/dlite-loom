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
import { activeHost } from "../../services/host";
import { fileSession } from "../../screens/skillBake/state/fileSession";
import { work } from "../../screens/skillBake/state/workspaceStore";
import { openMenu } from "../../shared/interactions/contextMenu";
import { dragSource } from "../../shared/interactions/drag";
import { buildPresetCardMenu } from "../../shared/interactions/menus";
import { presetName, presetOf, presets, shownWorkspace } from "../../shared/state/presets";
import * as css from "./NodeCarousel.css";

type CatalogKind = "preset" | "skill" | "node";
type Filter = "all" | CatalogKind;

type CatalogItem = {
  id: string;
  kind: CatalogKind;
  name: string;
  desc: string;
  tag: string;
  presetKey?: string;
  readable?: boolean;
  icon: () => JSX.Element;
};

/** Temporary dummy catalog for rolling through skills and nodes in the Node sidebar. */
const DUMMY_ITEMS: readonly CatalogItem[] = [
  { id: "skill-review", kind: "skill", name: "Code Review", desc: "미구현", tag: "skill/review", icon: () => <ShieldCheck aria-hidden="true" /> },
  { id: "node-prompt", kind: "node", name: "Prompt Node", desc: "미구현", tag: "node/prompt", icon: () => <Sparkles aria-hidden="true" /> },
  { id: "skill-commit", kind: "skill", name: "Git Commit", desc: "미구현", tag: "skill/git", icon: () => <GitCommitHorizontal aria-hidden="true" /> },
  { id: "node-router", kind: "node", name: "Router Node", desc: "미구현", tag: "node/router", icon: () => <Split aria-hidden="true" /> },
  { id: "skill-refactor", kind: "skill", name: "Refactor", desc: "미구현", tag: "skill/code", icon: () => <WandSparkles aria-hidden="true" /> },
  { id: "node-agent", kind: "node", name: "Agent Worker", desc: "미구현", tag: "node/worker", icon: () => <Bot aria-hidden="true" /> },
  { id: "skill-test", kind: "skill", name: "Test Writer", desc: "미구현", tag: "skill/qa", icon: () => <FileCode aria-hidden="true" /> },
  { id: "node-shell", kind: "node", name: "Shell Step", desc: "미구현", tag: "node/exec", icon: () => <Terminal aria-hidden="true" /> },
  { id: "skill-polish", kind: "skill", name: "UI Polish", desc: "미구현", tag: "skill/ui", icon: () => <Layers aria-hidden="true" /> },
  { id: "node-merge", kind: "node", name: "Aggregator", desc: "미구현", tag: "node/merge", icon: () => <Cpu aria-hidden="true" /> },
];

const FILTERS: readonly { id: Filter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "preset", label: "프리셋" },
  { id: "skill", label: "스킬" },
  { id: "node", label: "노드" },
];

const BADGE_LABEL: Record<CatalogKind, string> = {
  preset: "PRESET",
  skill: "SKILL",
  node: "NODE",
};

/**
 * Rolling vertical drum carousel for browsing Presets, Skills & Nodes in the Node sidebar.
 */
export function NodeCarousel(props: { mobile: boolean }) {
  const [filter, setFilter] = createSignal<Filter>("all");
  const [activeIndex, setActiveIndex] = createSignal(0);
  let drumEl: HTMLDivElement | undefined;
  let raf: number | undefined;
  let rollingTo: { index: number; top: number } | undefined;

  const presetItems = createMemo<CatalogItem[]>(() =>
    presets().presets.map(entry => {
      const isOpen = entry.key === work.presetKey();
      const name = isOpen ? (work.state.preset.name || entry.key) : presetName(entry);
      const description = isOpen ? (work.state.preset.description ?? "") : (entry.description ?? "");
      const desc = description.trim()
        || (entry.workspaces.length ? `워크스페이스 ${entry.workspaces.length}개에서 사용 중` : "설명 없음");
      return {
        id: `preset:${entry.key}`,
        kind: "preset",
        name,
        desc,
        tag: `preset/${entry.key}`,
        presetKey: entry.key,
        readable: entry.name !== null,
        icon: () => <Layers aria-hidden="true" />,
      };
    }),
  { name: "NodeCarousel.presetItems" });

  const items = createMemo(() => {
    const f = filter();
    if (f === "all") return [...presetItems(), ...DUMMY_ITEMS];
    if (f === "preset") return presetItems();
    return DUMMY_ITEMS.filter(item => item.kind === f);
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
    if (rollingTo) {
      if (Math.abs(drumEl.scrollTop - rollingTo.top) <= 2 || nearest === rollingTo.index) {
        rollingTo = undefined;
        setActiveIndex(() => nearest);
      }
    } else {
      setActiveIndex(() => nearest);
    }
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
    const top = clamped * rowH;
    rollingTo = smooth && Math.abs(drumEl.scrollTop - top) > 2 ? { index: clamped, top } : undefined;
    setActiveIndex(() => clamped);
    drumEl.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
  }

  function presetMenu(x: number, y: number, key: string, readable: boolean) {
    const here = shownWorkspace();
    openMenu(x, y, buildPresetCardMenu({
      key,
      opened: work.presetKey() === key,
      readable,
      hasWorkspace: !!here,
      applied: !!here && presetOf(here.id) === key,
      fixed: key === "default",
      canManage: activeHost.canNow("manage"),
      handlers: {
        open: target => void fileSession.openPreset(target),
        apply: target => { if (here) void fileSession.apply(target, here.id); },
        remove: target => void fileSession.deletePreset(target),
      },
    }));
  }

  onSettled(() => {
    if (!drumEl) return;
    const observer = new ResizeObserver(() => updateRollVisuals());
    observer.observe(drumEl);
    return () => observer.disconnect();
  });

  createEffect(() => filter(), () => {
    rollingTo = undefined;
    setActiveIndex(() => 0);
    requestAnimationFrame(() => {
      drumEl?.scrollTo({ top: 0, behavior: "auto" });
      updateRollVisuals();
    });
  });

  createEffect(() => items().length, () => {
    requestAnimationFrame(() => updateRollVisuals());
  });

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); rollTo(activeIndex() + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); rollTo(activeIndex() - 1); }
    else if (e.key === "Home") { e.preventDefault(); rollTo(0); }
    else if (e.key === "End") { e.preventDefault(); rollTo(items().length - 1); }
  }

  return (
    <section class={css.panel} aria-label="프리셋, 스킬 및 노드 탐색">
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
          aria-label="프리셋, 스킬 및 노드 롤러"
          onScroll={scheduleVisuals}
          onKeyDown={onKeyDown}
        >
          <For each={items()} keyed={item => item.id}>{(item, idx) => (
            <button
              type="button"
              role="option"
              class={css.card}
              aria-selected={activeIndex() === idx() ? "true" : "false"}
              data-open={item().presetKey && work.presetKey() === item().presetKey ? "true" : undefined}
              onPointerDown={e => {
                const cur = item();
                if (!cur.presetKey || !e.isPrimary) return;
                const el = e.currentTarget as HTMLElement;
                dragSource(e, { kind: "preset", id: cur.presetKey }, {
                  copy: () => activeHost.canNow("manage") ? el : null,
                  hold: (x, y) => presetMenu(x, y, cur.presetKey!, cur.readable !== false),
                });
              }}
              onContextMenu={e => {
                const cur = item();
                if (!cur.presetKey) return;
                e.preventDefault();
                e.stopPropagation();
                presetMenu(e.clientX, e.clientY, cur.presetKey, cur.readable !== false);
              }}
              onClick={() => {
                rollTo(idx());
                const cur = item();
                if (!props.mobile && cur.presetKey && cur.readable) void fileSession.openPreset(cur.presetKey);
              }}
            >
              <span class={css.iconBox} data-kind={item().kind}>{item().icon()}</span>
              <span class={css.cardBody}>
                <span class={css.cardTop}>
                  <span class={css.cardName}>{item().name}</span>
                  <span class={css.badge} data-kind={item().kind}>
                    {BADGE_LABEL[item().kind]}
                  </span>
                </span>
                <span class={css.cardDesc}>{item().desc}</span>
              </span>
            </button>
          )}</For>
        </div>
      </div>

      <Show when={items().length > 0}>
        <div class={css.preview}>
          <span class={css.previewTag}>{focused()?.tag ?? ""}</span>
          <span>{Math.min(activeIndex() + 1, items().length)} / {items().length}</span>
        </div>
      </Show>
    </section>
  );
}
