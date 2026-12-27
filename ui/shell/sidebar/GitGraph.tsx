import GitGraphIcon from "@lucide/solid/icons/git-graph";
import { createMemo, For, Show } from "solid-js";
import { buildTree, PAD_Y, ROW_H, type TreeNode } from "./gitTree";
import type { GitOverview } from "../../services/git";
import { can } from "../../services/host";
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
} from "../../shared/state/gitState";
import { shouldReduceMotion } from "../../shared/state/settings";
import * as css from "./GitGraph.css";

const SCROLL_THRESHOLD_PX = 140;

/**
 * Animated Git commit & branch tree for the Git sidebar.
 * Replays the upward tree-growth animation on screen entry / repo / branch / base change,
 * supports bounded infinite scroll for older commits, syncs commit selection with the Git screen,
 * and offers a commit context menu (copy hashes/subject, branch from commit, set base, checkout).
 */
export function GitGraph(props: {
  overview: GitOverview | null;
  loading: boolean;
  folder: string | null;
  enteredAt: number;
}) {
  // Only replay the intro tree-growth animation when entering the screen or switching repo/branch/base.
  const animKey = createMemo(() => {
    const ov = props.overview;
    if (!ov) return "";
    return `${props.enteredAt}|${ov.root}|${ov.head.branch ?? ""}|${ov.base_chosen ? (ov.base ?? "") : ""}`;
  }, { name: "GitGraph.animKey" });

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
      canManage: can("manage"),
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
          <GitGraphIcon aria-hidden="true" />
          <span>Git Graph</span>
        </span>
        <Show when={props.overview?.head.branch ?? props.overview?.head.oid?.slice(0, 7)}>{branch =>
          <span class={css.branchPill} title={branch()}>{branch()}</span>
        }</Show>
      </div>
      <div class={css.scroll} onScroll={e => handleScroll(e.currentTarget)}>
        <Show when={animKey()} keyed fallback={
          <div class={css.empty}>
            {!props.folder
              ? "폴더가 연결된 워크스페이스를 선택하세요"
              : props.loading
                ? "Git 그래프 불러오는 중…"
                : "Git 저장소가 아니에요"}
          </div>
        }>
          {_ => (
            <Show when={graph()}>{tree => (
              <>
                <div class={css.stage}>
                  <svg
                    class={css.svg}
                    width={tree().width}
                    height={tree().height}
                    viewBox={`0 0 ${tree().width} ${tree().height}`}
                    aria-hidden="true"
                  >
                    <path class={css.trunkGlow} d={tree().trunkD} pathLength={1} />
                    <path class={css.trunkPath} d={tree().trunkD} pathLength={1} />
                    <Show when={tree().workD} keyed>{d =>
                      <path class={css.workStem} d={d} />
                    }</Show>
                    <For each={tree().branches}>{b => (
                      <path
                        ref={el => el.style.setProperty("--grow-delay", `${b.delayMs}ms`)}
                        class={css.branchPath}
                        data-tone={String(b.tone)}
                        d={b.d}
                        pathLength={1}
                      />
                    )}</For>
                    <For each={tree().nodes}>{n => (
                      <g
                        ref={el => el.style.setProperty("--grow-delay", `${n.delayMs}ms`)}
                        class={css.nodeGroup}
                      >
                        <Show when={n.kind === "head" || n.kind === "staged"}>
                          <circle class={css.nodeHalo} cx={n.x} cy={n.y} r={7.5} />
                        </Show>
                        <circle
                          class={css.nodeDot}
                          data-kind={n.kind}
                          data-tone={n.tone}
                          cx={n.x}
                          cy={n.y}
                          r={n.kind === "head" ? 4.8 : 3.8}
                        />
                      </g>
                    )}</For>
                  </svg>
                  <div
                    class={css.rows}
                    ref={el => { el.style.setProperty("padding-block", `${PAD_Y}px`); }}
                  >
                    <For each={tree().nodes}>{n => (
                      <div
                        ref={el => {
                          el.style.setProperty("--row-h", `${ROW_H}px`);
                          el.style.setProperty("--grow-delay", `${n.delayMs}ms`);
                        }}
                        role={n.layerKey ? "button" : undefined}
                        tabindex={n.layerKey ? 0 : undefined}
                        class={css.row}
                        data-root={!n.layerKey ? "yes" : undefined}
                        data-selected={n.layerKey && selectedLayerId() === layerId(n.layerKey) ? "yes" : undefined}
                        data-tip={n.tip}
                        onClick={() => selectNode(n)}
                        onKeyDown={e => { if (n.layerKey && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); selectNode(n); } }}
                        onPointerDown={e => {
                          if (n.oid && e.pointerType === "touch") {
                            press(e, { hold: (x, y) => openCommitMenu(x, y, n) });
                          }
                        }}
                        onContextMenu={e => {
                          if (!n.oid) return;
                          e.preventDefault();
                          e.stopPropagation();
                          openCommitMenu(e.clientX, e.clientY, n);
                        }}
                      >
                        <div class={css.rowTop}>
                          <span class={css.hash} data-kind={n.kind}>{n.hash}</span>
                          <span class={css.subject}>{n.label}</span>
                          <Show when={n.sideTag} keyed>{tag =>
                            <span class={css.sideTag} data-tone={String(tag.tone)} title={tag.name}>
                              {tag.name}
                            </span>
                          }</Show>
                        </div>
                        <span class={css.subMeta}>{n.meta}</span>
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
            )}</Show>
          )}
        </Show>
      </div>
    </section>
  );
}
