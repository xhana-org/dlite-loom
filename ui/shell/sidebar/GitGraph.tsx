import GitGraphIcon from "@lucide/solid/icons/git-graph";
import { createMemo, For, Show } from "solid-js";
import type { GitLayer, GitOverview, LayerKey } from "../../services/git";
import { can } from "../../services/host";
import { layerId, when } from "../../shared/gitFormat";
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

const ROW_H = 34;
const PAD_Y = 14;
const TRUNK_X = 14;
const LANE_STEP = 13;
const MAX_SIDE_BRANCHES = 3;
const SCROLL_THRESHOLD_PX = 140;

type NodeKind = "unstaged" | "staged" | "head" | "commit" | "root";

type TreeNode = {
  id: string;
  kind: NodeKind;
  layerKey: LayerKey | null;
  oid?: string;
  short?: string;
  subject?: string;
  y: number;
  hash: string;
  label: string;
  meta: string;
  tip: string;
  delayMs: number;
  sideTag?: { name: string; tone: number };
};

type SideBranch = {
  id: string;
  name: string;
  tone: number;
  d: string;
  tipX: number;
  tipY: number;
  delayMs: number;
};

type TreeLayout = {
  width: number;
  height: number;
  trunkD: string;
  workD: string | null;
  nodes: TreeNode[];
  branches: SideBranch[];
};

/**
 * Builds a bottom-up git tree from `GitOverview` plus any cursor-paged older commits:
 * the base/oldest commit sits at the bottom and grows upward toward HEAD, staged, and unstaged buds,
 * with sibling local branches / worktrees sprouting outward along curved Bézier shoots.
 */
function buildTree(overview: GitOverview, allLayers: readonly GitLayer[], more: boolean, instant: boolean): TreeLayout {
  const staged = allLayers.find(l => l.key.kind === "staged");
  const unstaged = allLayers.find(l => l.key.kind === "unstaged");
  const commits = allLayers.filter(l => l.key.kind === "commit");

  // Ordered top (crown) -> bottom (root).
  const raw: Omit<TreeNode, "y" | "delayMs">[] = [];
  if (unstaged) {
    const count = unstaged.files?.length ?? 0;
    raw.push({
      id: "unstaged",
      kind: "unstaged",
      layerKey: unstaged.key,
      hash: "WT",
      label: "Working Tree",
      meta: `${count}개 변경`,
      tip: `스테이징 전 변경 ${count}개`,
    });
  }
  if (staged) {
    const count = staged.files?.length ?? 0;
    raw.push({
      id: "staged",
      kind: "staged",
      layerKey: staged.key,
      hash: "IDX",
      label: "Staged",
      meta: `${count}개 준비됨`,
      tip: `커밋 준비됨 ${count}개`,
    });
  }
  commits.forEach((layer, idx) => {
    const c = layer.commit;
    if (!c || layer.key.kind !== "commit") return;
    raw.push({
      id: layer.key.oid,
      kind: idx === 0 ? "head" : "commit",
      layerKey: layer.key,
      oid: layer.key.oid,
      short: c.short,
      subject: c.subject,
      hash: c.short,
      label: c.subject || "(메시지 없음)",
      meta: `${c.author} · ${when(c.time)}`,
      tip: `${c.short} ${c.subject} (${c.author})`,
    });
  });

  // Ground the tree with a root/base anchor at the bottom.
  const rootName = overview.base_chosen
    ? (overview.base ?? "BASE")
    : (commits.length === 0 ? (overview.head.branch || overview.head.oid?.slice(0, 7) || "HEAD") : more ? "이전 커밋" : "초기 커밋");
  raw.push({
    id: "root",
    kind: commits.length === 0 ? "head" : "root",
    layerKey: null,
    hash: commits.length === 0 ? (overview.head.oid?.slice(0, 7) ?? "HEAD") : overview.base_chosen ? "BASE" : "ROOT",
    label: rootName,
    meta: commits.length === 0 ? "깨끗한 상태" : more ? "스크롤하여 더 보기" : overview.base_chosen ? "분기 기준" : "히스토리 시작",
    tip: `기준: ${rootName}`,
  });

  const currentBranch = overview.head.branch;
  const siblingNames: string[] = [];
  for (const wt of overview.worktrees) {
    if (wt.branch && wt.branch !== currentBranch && !siblingNames.includes(wt.branch)) {
      siblingNames.push(wt.branch);
    }
  }
  for (const b of overview.branches) {
    if (!b.remote && !b.current && b.name !== overview.base && !siblingNames.includes(b.name)) {
      siblingNames.push(b.name);
    }
    if (siblingNames.length >= MAX_SIDE_BRANCHES) break;
  }
  const sideList = siblingNames.slice(0, MAX_SIDE_BRANCHES);

  const total = raw.length;
  const height = total * ROW_H + PAD_Y * 2;
  const nodes: TreeNode[] = raw.map((item, i) => {
    const fromBottom = total - 1 - i;
    const delayMs = instant ? 0 : Math.min(480, 60 + Math.min(fromBottom, 14) * 30);
    return { ...item, y: PAD_Y + i * ROW_H + ROW_H / 2, delayMs };
  });

  const bottomY = nodes[nodes.length - 1]!.y;
  const firstCommitIdx = nodes.findIndex(n => n.kind === "head" || n.kind === "commit" || n.kind === "root");
  const commitTopY = nodes[Math.max(0, firstCommitIdx)]!.y;
  const trunkD = bottomY === commitTopY
    ? `M ${TRUNK_X} ${bottomY + 10} L ${TRUNK_X} ${commitTopY}`
    : `M ${TRUNK_X} ${bottomY} L ${TRUNK_X} ${commitTopY}`;

  const crownY = nodes[0]!.y;
  const workD = crownY < commitTopY ? `M ${TRUNK_X} ${commitTopY} L ${TRUNK_X} ${crownY}` : null;

  const branches: SideBranch[] = sideList.map((name, i) => {
    const laneX = TRUNK_X + (i + 1) * LANE_STEP;
    const forkIdx = Math.max(firstCommitIdx, Math.min(nodes.length - 1, firstCommitIdx + 2 + i * 2));
    const tipIdx = Math.max(firstCommitIdx, forkIdx - 1 - (i % 2));
    const startY = nodes[forkIdx]!.y;
    const endY = tipIdx === forkIdx ? Math.max(PAD_Y + 6, startY - ROW_H * 0.72) : nodes[tipIdx]!.y;
    const midY = (startY + endY) / 2;
    const d = `M ${TRUNK_X} ${startY} C ${TRUNK_X} ${midY}, ${laneX} ${startY - (startY - endY) * 0.35}, ${laneX} ${endY}`;
    const delayMs = instant ? 0 : 200 + i * 100;
    const hostRow = nodes[tipIdx];
    if (hostRow && !hostRow.sideTag) {
      hostRow.sideTag = { name, tone: i % 4 };
    }
    return { id: `side-${i}-${name}`, name, tone: i % 4, d, tipX: laneX, tipY: endY, delayMs };
  });

  const width = TRUNK_X + sideList.length * LANE_STEP + 14;
  return { width, height, trunkD, workD, nodes, branches };
}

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
    return buildTree(ov, hist.layers, hist.more, shouldReduceMotion());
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
                      <>
                        <path
                          ref={el => el.style.setProperty("--grow-delay", `${b.delayMs}ms`)}
                          class={css.branchPath}
                          data-tone={String(b.tone)}
                          d={b.d}
                          pathLength={1}
                        />
                        <g
                          ref={el => el.style.setProperty("--grow-delay", `${b.delayMs + 240}ms`)}
                          class={css.nodeGroup}
                        >
                          <circle
                            class={css.nodeDot}
                            data-tone={String(b.tone)}
                            cx={b.tipX}
                            cy={b.tipY}
                            r={3.5}
                          />
                        </g>
                      </>
                    )}</For>
                    <For each={tree().nodes}>{n => (
                      <g
                        ref={el => el.style.setProperty("--grow-delay", `${n.delayMs}ms`)}
                        class={css.nodeGroup}
                      >
                        <Show when={n.kind === "head" || n.kind === "staged"}>
                          <circle class={css.nodeHalo} cx={TRUNK_X} cy={n.y} r={7.5} />
                        </Show>
                        <circle
                          class={css.nodeDot}
                          data-kind={n.kind}
                          cx={TRUNK_X}
                          cy={n.y}
                          r={n.kind === "head" ? 4.8 : n.kind === "root" ? 4.2 : 3.8}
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
                          <span class={css.subject} data-kind={n.kind}>{n.label}</span>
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
