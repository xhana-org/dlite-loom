import GitGraphIcon from "@lucide/solid/icons/git-graph";
import { createMemo, For, Show } from "solid-js";
import type { GitOverview } from "../../services/git";
import { when } from "../../shared/gitFormat";
import { shouldReduceMotion } from "../../shared/state/settings";
import * as css from "./GitGraph.css";

const ROW_H = 34;
const PAD_Y = 14;
const TRUNK_X = 14;
const LANE_STEP = 13;
const MAX_COMMITS = 18;
const MAX_SIDE_BRANCHES = 3;

type NodeKind = "unstaged" | "staged" | "head" | "commit" | "root";

type TreeNode = {
  id: string;
  kind: NodeKind;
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
 * Builds a bottom-up git tree from `GitOverview`:
 * the base/oldest commit sits at the bottom and grows upward toward HEAD, staged, and unstaged buds,
 * with sibling local branches / worktrees sprouting outward along curved Bézier shoots.
 */
function buildTree(overview: GitOverview, instant: boolean): TreeLayout {
  const staged = overview.layers.find(l => l.key.kind === "staged");
  const unstaged = overview.layers.find(l => l.key.kind === "unstaged");
  const commits = overview.layers.filter(l => l.key.kind === "commit").slice(0, MAX_COMMITS);

  // Ordered top (crown) -> bottom (root).
  const raw: Omit<TreeNode, "y" | "delayMs">[] = [];
  if (unstaged) {
    const count = unstaged.files?.length ?? 0;
    raw.push({
      id: "unstaged",
      kind: "unstaged",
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
      hash: "IDX",
      label: "Staged",
      meta: `${count}개 준비됨`,
      tip: `커밋 준비됨 ${count}개`,
    });
  }
  commits.forEach((layer, idx) => {
    const c = layer.commit;
    if (!c) return;
    raw.push({
      id: layer.key.kind === "commit" ? layer.key.oid : `c-${idx}`,
      kind: idx === 0 ? "head" : "commit",
      hash: c.short,
      label: c.subject || "(메시지 없음)",
      meta: `${c.author} · ${when(c.time)}`,
      tip: `${c.short} ${c.subject} (${c.author})`,
    });
  });

  // Always ground the tree with a root/base node at the bottom.
  const rootName = overview.base || overview.head.branch || overview.head.oid?.slice(0, 7) || "HEAD";
  raw.push({
    id: "root",
    kind: commits.length === 0 ? "head" : "root",
    hash: commits.length === 0 ? (overview.head.oid?.slice(0, 7) ?? "HEAD") : "BASE",
    label: rootName,
    meta: commits.length === 0 ? "깨끗한 상태" : overview.more_commits ? "이전 커밋 더 있음" : "분기 기준",
    tip: `기준: ${rootName}`,
  });

  // Sibling branches / linked worktrees to sprout as organic side shoots.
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
    const delayMs = instant ? 0 : Math.min(540, 80 + fromBottom * 48);
    return { ...item, y: PAD_Y + i * ROW_H + ROW_H / 2, delayMs };
  });

  // Trunk grows from bottom root up to the highest committed/head node.
  const bottomY = nodes[nodes.length - 1]!.y;
  const firstCommitIdx = nodes.findIndex(n => n.kind === "head" || n.kind === "commit" || n.kind === "root");
  const commitTopY = nodes[Math.max(0, firstCommitIdx)]!.y;
  const trunkD = bottomY === commitTopY
    ? `M ${TRUNK_X} ${bottomY + 10} L ${TRUNK_X} ${commitTopY}`
    : `M ${TRUNK_X} ${bottomY} L ${TRUNK_X} ${commitTopY}`;

  // Optional dashed stem from HEAD up into staged/unstaged buds.
  const crownY = nodes[0]!.y;
  const workD = crownY < commitTopY ? `M ${TRUNK_X} ${commitTopY} L ${TRUNK_X} ${crownY}` : null;

  // Sprout side shoots upward from lower trunk nodes so the silhouette reads like a living tree.
  const branches: SideBranch[] = sideList.map((name, i) => {
    const laneX = TRUNK_X + (i + 1) * LANE_STEP;
    const forkIdx = Math.max(firstCommitIdx, nodes.length - 1 - Math.min(i, Math.max(0, nodes.length - 2)));
    const tipIdx = Math.max(0, forkIdx - 1 - (i % 2));
    const startY = nodes[forkIdx]!.y;
    const endY = tipIdx === forkIdx ? Math.max(PAD_Y + 6, startY - ROW_H * 0.72) : nodes[tipIdx]!.y;
    const midY = (startY + endY) / 2;
    const d = `M ${TRUNK_X} ${startY} C ${TRUNK_X} ${midY}, ${laneX} ${startY - (startY - endY) * 0.35}, ${laneX} ${endY}`;
    const delayMs = instant ? 0 : 220 + i * 110;
    // Attach the side branch pill to the closest row at tipIdx if unoccupied.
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
 * Replays a bottom-to-top tree growth animation whenever `enteredAt` or the repository changes.
 */
export function GitGraph(props: {
  overview: GitOverview | null;
  loading: boolean;
  folder: string | null;
  enteredAt: number;
}) {
  // Only re-key and replay the tree-growth animation when screen entry, repo, branch, base, or graph topology actually changes.
  const graphSignature = createMemo(() => {
    const ov = props.overview;
    if (!ov) return "";
    const layers = ov.layers.map(l =>
      l.key.kind === "commit" ? l.key.oid : `${l.key.kind}:${l.files?.length ?? 0}`,
    ).join(",");
    const branches = ov.branches.filter(b => !b.remote).map(b => b.name).join(",");
    return `${props.enteredAt}|${ov.root}|${ov.head.branch ?? ""}|${ov.base ?? ""}|${layers}|${branches}`;
  }, { name: "GitGraph.graphSignature" });

  const rendered = createMemo(() => {
    const sig = graphSignature();
    const ov = props.overview;
    if (!sig || !ov) return null;
    return { key: sig, graph: buildTree(ov, shouldReduceMotion()) };
  }, { name: "GitGraph.rendered" });

  return (
    <section class={css.panel} aria-label="Git 그래프">
      <div class={css.header}>
        <span class={css.heading}>
          <GitGraphIcon aria-hidden="true" />
          <span>Git Graph</span>
        </span>
        <Show when={props.overview?.head.branch}>{branch =>
          <span class={css.branchPill} title={branch()}>{branch()}</span>
        }</Show>
      </div>
      <div class={css.scroll}>
        <Show when={rendered()} keyed fallback={
          <div class={css.empty}>
            {!props.folder
              ? "폴더가 연결된 워크스페이스를 선택하세요"
              : props.loading
                ? "Git 그래프 불러오는 중…"
                : "Git 저장소가 아니에요"}
          </div>
        }>
          {({ graph }) => (
            <div class={css.stage}>
              <svg
                class={css.svg}
                width={graph.width}
                height={graph.height}
                viewBox={`0 0 ${graph.width} ${graph.height}`}
                aria-hidden="true"
              >
                <path class={css.trunkGlow} d={graph.trunkD} pathLength={1} />
                <path class={css.trunkPath} d={graph.trunkD} pathLength={1} />
                <Show when={graph.workD} keyed>{d =>
                  <path class={css.workStem} d={d} />
                }</Show>
                <For each={graph.branches}>{b => (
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
                <For each={graph.nodes}>{n => (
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
                <For each={graph.nodes}>{n => (
                  <div
                    ref={el => {
                      el.style.setProperty("--row-h", `${ROW_H}px`);
                      el.style.setProperty("--grow-delay", `${n.delayMs}ms`);
                    }}
                    class={css.row}
                    data-tip={n.tip}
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
          )}
        </Show>
      </div>
    </section>
  );
}
