import GitGraphIcon from "@lucide/solid/icons/git-graph";
import { createEffect, createMemo, For, onSettled, Show } from "solid-js";
import { buildTree, type TreeNode } from "./gitTree";
import type { GitOverview } from "../../services/git";
import { layerId } from "../../shared/gitFormat";
import { openMenu } from "../../shared/interactions/contextMenu";
import { buildGitCommitMenu } from "../../shared/interactions/menus";
import { press } from "../../shared/interactions/press";
import {
  activeGitLayer,
  focusGitLayer,
  historyScopeOf,
  layersWithHistory,
  loadingMoreScope,
  loadMoreCommits,
  MAX_LOADED_COMMITS,
  requestBranchFrom,
  requestGitCommitAction,
} from "../../screens/git/gitState";
import { shouldReduceMotion } from "../../shared/state/settings";
import * as css from "./GitGraph.css";

const SCROLL_THRESHOLD_PX = 140;

/** A commit/work node dot (and optional pulsing halo). Outside the SVG so it stays circular regardless of row height. */
function NodeMarker(props: { kind: TreeNode["kind"]; tone?: number; onRemote?: boolean; x: number; row: number }) {
  let el!: HTMLSpanElement;
  createEffect(() => ({ x: props.x, row: props.row }), ({ x, row }) => {
    el.style.setProperty("--node-x", `${x}px`);
    el.style.setProperty("--node-row", String(row));
  });
  return (
    <span ref={e => { el = e; }} class={css.nodeGroup} data-row-index={props.row} aria-hidden="true">
      <Show when={props.kind === "head" || props.kind === "staged"}>
        <span class={css.nodeHalo} data-kind={props.kind} />
      </Show>
      <span
        class={css.nodeDot}
        data-kind={props.kind}
        data-tone={props.tone}
        data-remote={props.onRemote ? "yes" : undefined}
      />
    </span>
  );
}

/** A remote branch's tip, over the commit's dot. Outside the SVG, which stretches with the row height. */
function RemoteBadge(props: { names: string; upstream: boolean; x: number; row: number }) {
  let el!: HTMLSpanElement;
  createEffect(() => ({ x: props.x, row: props.row }), ({ x, row }) => {
    el.style.setProperty("--node-x", `${x}px`);
    el.style.setProperty("--node-row", String(row));
  });
  return (
    <span ref={e => { el = e; }} class={css.remote} role="img" aria-label={props.names} data-tip={props.names}
      data-row-index={props.row} data-upstream={props.upstream ? "yes" : undefined} />
  );
}

/**
 * Animated Git commit & branch tree for the Git sidebar.
 * Replays the upward tree-growth animation on screen entry or repository change,
 * supports bounded infinite scroll for older commits, syncs commit selection with the Git screen,
 * and offers a commit context menu (copy hashes/subject, branch from commit, set base, checkout).
 */
export function GitGraph(props: {
  overview: GitOverview | null;
  loading: boolean;
  canManage: boolean;
  folder: string | null;
}) {
  let scroll!: HTMLDivElement;
  const history = createMemo(() => {
    const ov = props.overview;
    return ov ? layersWithHistory(ov) : null;
  }, { name: "GitGraph.history" });

  const graph = createMemo(() => {
    const ov = props.overview;
    const hist = history();
    if (!ov || !hist) return null;
    return buildTree(ov, hist.layers, shouldReduceMotion());
  }, { name: "GitGraph.graph" });

  const isLoadingMore = createMemo(() => {
    const ov = props.overview;
    return !!ov && loadingMoreScope() === historyScopeOf(ov);
  }, { name: "GitGraph.isLoadingMore" });

  const selectedLayerId = createMemo(() => {
    const active = activeGitLayer();
    const root = props.overview?.root;
    if (!active || !root || active.root !== root) return null;
    return layerId(active.key);
  }, { name: "GitGraph.selectedLayerId" });

  const isSelected = (node: TreeNode) => node.layerKey && selectedLayerId() === layerId(node.layerKey);

  function copyText(text: string) {
    void navigator.clipboard?.writeText(text).catch(() => {});
  }

  function openCommitMenu(x: number, y: number, node: TreeNode) {
    const root = props.overview?.root;
    if (!root || !node.oid || !node.short) return;
    openMenu(x, y, buildGitCommitMenu({
      oid: node.oid,
      short: node.short,
      subject: node.subject ?? "",
      canManage: props.canManage,
      handlers: {
        copyShort: copyText,
        copyFull: copyText,
        copySubject: copyText,
        createBranchFrom: oid => requestBranchFrom(root, oid),
        setAsBase: oid => requestGitCommitAction(root, "set-base", oid),
        checkout: oid => requestGitCommitAction(root, "checkout", oid),
      },
    }));
  }

  function selectNode(node: TreeNode) {
    const root = props.overview?.root;
    if (!root || !node.layerKey) return;
    focusGitLayer(root, node.layerKey);
  }

  function handleScroll(el: HTMLDivElement) {
    const ov = props.overview;
    const hist = history();
    if (!ov || !hist || !hist.more) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < SCROLL_THRESHOLD_PX) {
      void loadMoreCommits(ov);
    }
  }

  return (
    <section class={css.panel} aria-label="Git 그래프">
      <div class={css.header}>
        <span class={css.heading}>
          <GitGraphIcon class={css.headingIcon} aria-hidden="true" />
          <span>Git Graph</span>
        </span>
        <Show when={props.overview?.head.branch ?? props.overview?.head.oid?.slice(0, 7)}>{branch =>
          <span class={css.branchPill} data-tip={branch()}>{branch()}</span>
        }</Show>
      </div>
      <div class={css.scroll} ref={el => { scroll = el; }} onScroll={e => handleScroll(e.currentTarget)}>
        <Show when={props.overview?.root} keyed fallback={
          <div class={css.empty}>
            {!props.folder
              ? "폴더가 연결된 워크스페이스를 선택하세요"
              : props.loading
                ? "Git 그래프 불러오는 중…"
                : "Git 저장소가 아니에요"}
          </div>
        }>
          {_ => {
            let stage: HTMLDivElement | undefined;
            // Replay commit history chronologically upward from the bottom edge of the viewport.
            onSettled(() => {
              if (!stage || shouldReduceMotion()) return;
              scroll.scrollTop = 0;
              const viewH = scroll.clientHeight || stage.scrollHeight || 1;
              const rowEls = stage.querySelectorAll<HTMLElement>("div[data-row-index]");
              let bottomVisible = rowEls.length - 1;
              for (let i = 0; i < rowEls.length; i++) {
                if (rowEls[i]!.offsetTop < viewH) bottomVisible = i;
                else break;
              }
              const step = bottomVisible > 0 ? Math.min(48, 550 / bottomVisible) : 0;
              const timeOf = (idx: number) => Math.round(Math.max(0, bottomVisible - idx) * step);

              for (const el of stage.querySelectorAll<SVGPathElement>("[data-edge-parent]")) {
                const parentIdx = Number(el.dataset.edgeParent);
                const childIdx = Number(el.dataset.edgeChild);
                if (childIdx > bottomVisible) continue;
                const len = el.getTotalLength();
                if (len <= 0) continue;
                const startMs = timeOf(Math.min(parentIdx, bottomVisible));
                const endMs = timeOf(childIdx);
                const span = Math.max(1, parentIdx - childIdx);
                const visibleFrac = parentIdx > bottomVisible ? (bottomVisible - childIdx) / span : 1;
                el.style.strokeDasharray = `${len} ${len + 16}`;
                const anim = el.animate(
                  [
                    { strokeDashoffset: -len * visibleFrac, opacity: 0 },
                    { strokeDashoffset: -len * visibleFrac, opacity: 1, offset: 0.01 },
                    { strokeDashoffset: 0, opacity: 1 },
                  ],
                  { duration: Math.max(70, endMs - startMs), delay: startMs, easing: "linear", fill: "backwards" },
                );
                anim.onfinish = () => { el.style.strokeDasharray = ""; };
              }
              for (const el of stage.querySelectorAll<SVGPathElement>("[data-work-stem]")) {
                const headIdx = Number(el.dataset.workHead);
                const startMs = timeOf(Math.min(headIdx, bottomVisible));
                const endMs = timeOf(0);
                el.animate(
                  [
                    { clipPath: "inset(100% 0 0 0)", opacity: 0.45 },
                    { clipPath: "inset(0% 0 0 0)", opacity: 0.85 },
                  ],
                  { duration: Math.max(110, endMs - startMs), delay: startMs, easing: "cubic-bezier(.22,.8,.22,1)", fill: "backwards" },
                );
              }
              for (const el of stage.querySelectorAll<HTMLElement | SVGElement>("[data-row-index]")) {
                const idx = Number(el.dataset.rowIndex);
                if (idx <= bottomVisible) {
                  el.style.setProperty("--grow-delay", timeOf(idx) + "ms");
                  el.dataset.intro = "";
                }
              }
            });
            return <Show when={graph()}>{tree => (
              <>
                <div class={css.stage} ref={el => { stage = el; }}>
                  <div class={css.graph}>
                    <svg
                      class={css.svg}
                      width={tree().width}
                      preserveAspectRatio="none"
                      viewBox={`0 0 ${tree().width} ${tree().height}`}
                      aria-hidden="true"
                    >
                      <For each={tree().trunkEdges} keyed={edge => edge.id}>{e => (
                        <path
                          data-edge-parent={e().parentIdx}
                          data-edge-child={e().childIdx}
                          data-remote={e().remote ? "yes" : undefined}
                          class={css.trunkGlow}
                          d={e().d}
                        />
                      )}</For>
                      <For each={tree().trunkEdges} keyed={edge => edge.id}>{e => (
                        <path
                          data-edge-parent={e().parentIdx}
                          data-edge-child={e().childIdx}
                          data-remote={e().remote ? "yes" : undefined}
                          class={css.trunkPath}
                          d={e().d}
                        />
                      )}</For>
                      <Show when={tree().workD} keyed>{d =>
                        <path data-work-stem="" data-work-head={tree().headIdx} class={css.workStem} d={d} />
                      }</Show>
                      <For each={tree().branches} keyed={edge => edge.id}>{b => (
                        <path
                          data-edge-parent={b().parentIdx}
                          data-edge-child={b().childIdx}
                          class={css.branchPath}
                          data-tone={String(b().tone)}
                          data-remote={b().remote ? "yes" : undefined}
                          d={b().d}
                        />
                      )}</For>
                    </svg>
                    <For each={tree().nodes} keyed={node => node.id}>{(n, idx) => (
                      <NodeMarker
                        kind={n().kind}
                        tone={n().tone}
                        onRemote={n().onRemote}
                        x={n().x}
                        row={idx()}
                      />
                    )}</For>
                    <For each={tree().nodes} keyed={node => node.id}>{(n, idx) => (
                      <Show when={n().remote}>{remote =>
                        <RemoteBadge names={remote().names} upstream={remote().upstream} x={n().x} row={idx()} />}
                      </Show>
                    )}</For>
                  </div>
                  <div class={css.rows}>
                    <For each={tree().nodes} keyed={node => node.id}>{(n, idx) => (
                      <div
                        data-row-index={idx()}
                        role={n().layerKey ? "button" : undefined}
                        tabindex={n().layerKey ? 0 : undefined}
                        class={css.row}
                        data-root={!n().layerKey ? "yes" : undefined}
                        data-selected={isSelected(n()) ? "yes" : undefined}
                        data-tip={n().tip}
                        onClick={() => selectNode(n())}
                        onKeyDown={e => { if (n().layerKey && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); selectNode(n()); } }}
                        onPointerDown={e => {
                          const node = n();
                          if (node.oid && e.pointerType === "touch") {
                            press(e, { hold: (x, y) => openCommitMenu(x, y, node) });
                          }
                        }}
                        onContextMenu={e => {
                          if (!n().oid) return;
                          e.preventDefault();
                          e.stopPropagation();
                          openCommitMenu(e.clientX, e.clientY, n());
                        }}
                      >
                        <div class={css.rowTop}>
                          <span class={css.hash} data-kind={n().kind} data-tone={n().tone} data-remote={n().onRemote ? "yes" : undefined}>{n().hash}</span>
                          <span class={css.subject}>{n().label}</span>
                          <Show when={n().sideTag} keyed>{tag =>
                            <span class={css.sideTag} data-tone={String(tag.tone)} data-tip={tag.name}>
                              {tag.name}
                            </span>
                          }</Show>
                        </div>
                        <div class={css.rowBottom}>
                          <span class={css.subMeta}>{n().meta}</span>
                          <Show when={n().remote}>{remote =>
                            <span
                              class={css.remoteTag}
                              data-upstream={remote().upstream ? "yes" : undefined}
                              data-tip={remote().names}
                            >
                              {remote().names}
                            </span>
                          }</Show>
                        </div>
                      </div>
                    )}</For>
                  </div>
                </div>
                <Show when={history()?.more || history()?.capped || isLoadingMore()}>
                  <div class={css.moreRow}>
                    <Show when={!history()?.capped} fallback={<span>최근 {MAX_LOADED_COMMITS}개까지 표시해요</span>}>
                      <button
                        type="button"
                        class={css.moreBtn}
                        disabled={isLoadingMore()}
                        onClick={() => { const ov = props.overview; if (ov) void loadMoreCommits(ov); }}
                      >
                        {isLoadingMore() ? "불러오는 중…" : "이전 커밋 더 보기"}
                      </button>
                    </Show>
                  </div>
                </Show>
              </>
            )}</Show>;
          }}
        </Show>
      </div>
    </section>
  );
}
