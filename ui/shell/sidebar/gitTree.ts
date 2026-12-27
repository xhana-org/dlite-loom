import type { GitLayer, GitOverview, LayerKey } from "../../services/git";
import { when } from "../../shared/gitFormat.ts";

// SVG viewBox units. The row size in the stylesheet determines the physical height.
const ROW_H = 34;
const TRUNK_X = 14;
const LANE_STEP = 13;
/** Side lanes take turns with these tones; violet is left out, as it marks remote branches. */
const LANE_TONES = 3;

type NodeKind = "unstaged" | "staged" | "head" | "commit";

export type TreeNode = {
  x: number;
  tone?: number;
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
  /** Remote branches whose tip this commit is, as last fetched; `upstream`: the current branch's is among them. */
  remote?: { names: string; upstream: boolean };
  /** True when this node sits on the current branch's upstream lineage (pushed trunk or incoming upstream branch). */
  onRemote?: boolean;
};

type SideBranch = {
  id: string;
  tone: number;
  d: string;
  delayMs: number;
  parentIdx: number;
  childIdx: number;
  remote: boolean;
};

type TrunkEdge = {
  id: string;
  d: string;
  parentIdx: number;
  childIdx: number;
  remote: boolean;
};

type TreeLayout = {
  width: number;
  height: number;
  trunkD: string;
  trunkEdges: TrunkEdge[];
  workD: string | null;
  headIdx: number;
  nodes: TreeNode[];
  branches: SideBranch[];
};

/** Reserve a lane until its parent is reached in Git's topological order. */
export function buildTree(overview: GitOverview, allLayers: readonly GitLayer[], instant: boolean): TreeLayout {
  const staged = allLayers.find(l => l.key.kind === "staged");
  const unstaged = allLayers.find(l => l.key.kind === "unstaged");
  const commits = allLayers.filter(l => l.key.kind === "commit" && l.commit);

  // Ordered top (crown) -> bottom (root).
  const raw: Omit<TreeNode, "x" | "y" | "delayMs">[] = [];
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
  const parentsOf = new Map<string, string[]>();
  commits.forEach(layer => {
    const c = layer.commit;
    if (!c || layer.key.kind !== "commit") return;
    parentsOf.set(layer.key.oid, c.parents);
    raw.push({
      id: layer.key.oid,
      kind: layer.key.oid === overview.head.oid ? "head" : "commit",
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

  // HEAD always has a row, also when the chosen base leaves its own commits out.
  if (!raw.some(row => row.kind === "head")) {
    const label = overview.head.branch || overview.head.oid?.slice(0, 7) || "HEAD";
    raw.push({
      id: "head", kind: "head", layerKey: null, hash: overview.head.oid?.slice(0, 7) ?? "HEAD",
      label, tip: label, meta: "커밋 없음",
    });
  }
  const total = raw.length;
  const height = total * ROW_H;
  const nodes: TreeNode[] = raw.map((item, i) => ({
    ...item, x: TRUNK_X, y: (i + 0.5) * ROW_H,
    delayMs: instant ? 0 : Math.min(480, 60 + (total - 1 - i) * 30),
  }));
  const byOid = new Map<string, TreeNode>();
  for (const node of nodes) if (node.oid) byOid.set(node.oid, node);
  const headIdx = nodes.findIndex(n => n.kind === "head");
  const head = nodes[headIdx]!;
  if (overview.head.oid) byOid.set(overview.head.oid, head);
  const tips = new Map<string, string[]>();
  for (const branch of overview.branches) {
    if (branch.remote || branch.current || !byOid.has(branch.oid)) continue;
    const names = tips.get(branch.oid) ?? [];
    names.push(branch.name);
    tips.set(branch.oid, names);
  }
  for (const branch of overview.branches) {
    const node = branch.remote ? byOid.get(branch.oid) : undefined;
    if (!node) continue;
    const upstream = branch.name === overview.head.upstream;
    const before = node.remote;
    node.remote = {
      names: !before ? branch.name : upstream ? `${branch.name}, ${before.names}` : `${before.names}, ${branch.name}`,
      upstream: upstream || !!before?.upstream,
    };
  }

  const upstreamOid = overview.head.upstream
    ? overview.branches.find(b => b.remote && b.name === overview.head.upstream)?.oid
    : undefined;
  const remoteReach = new Set<string>();
  if (upstreamOid && byOid.has(upstreamOid)) {
    const stack = [upstreamOid];
    while (stack.length) {
      const oid = stack.pop()!;
      if (remoteReach.has(oid)) continue;
      remoteReach.add(oid);
      for (const p of parentsOf.get(oid) ?? []) {
        if (byOid.has(p)) stack.push(p);
      }
    }
  }

  const first = nodes.findIndex(n => n.kind === "head" || n.kind === "commit");
  type Edge = { child: TreeNode; childIdx: number; parent: TreeNode };
  // The trunk is HEAD's: commits above it, which only the upstream has, take side lanes.
  const pending: (Edge | { child: null; parent: TreeNode } | undefined)[] = first < headIdx ? [{ child: null, parent: head }] : [];
  const branches: SideBranch[] = [];
  const trunkEdges: TrunkEdge[] = [];
  const freeLane = () => {
    const free = pending.indexOf(undefined);
    return free < 0 ? pending.length : free;
  };
  for (let parentIdx = first; parentIdx < nodes.length; parentIdx++) {
    const node = nodes[parentIdx]!;
    const reserved = pending.findIndex(edge => edge?.parent === node);
    const lane = reserved < 0 ? freeLane() : reserved;
    node.x += lane * LANE_STEP;
    if (lane) node.tone = (lane - 1) % LANE_TONES;
    if (remoteReach.has(node.id) && (!lane || parentIdx < headIdx)) node.onRemote = true;
    const names = tips.get(node.oid!);
    if (names) node.sideTag = { name: names.join(", "), tone: node.tone ?? 0 };

    // Keep each incoming line separate until the shared ancestor's actual row.
    pending.forEach((edge, slot) => {
      if (edge?.parent !== node) return;
      pending[slot] = undefined;
      if (!edge.child) return;
      const { child, childIdx } = edge;
      const x = TRUNK_X + slot * LANE_STEP;
      const bend = Math.min(ROW_H, (node.y - child.y) / 2);
      const top = child.y + bend / 2, bottom = node.y - bend / 2;
      const d = `M ${child.x} ${child.y} C ${child.x} ${top} ${x} ${top} ${x} ${child.y + bend} `
        + `V ${node.y - bend} C ${x} ${bottom} ${node.x} ${bottom} ${node.x} ${node.y}`;
      if (!slot && !lane) {
        trunkEdges.push({
          id: child.id + ":" + node.id,
          d: `M ${child.x} ${child.y} V ${node.y}`,
          parentIdx,
          childIdx,
          remote: remoteReach.has(child.id),
        });
      } else {
        branches.push({
          id: child.id + ":" + node.id,
          d,
          tone: (Math.max(lane, slot) - 1) % LANE_TONES,
          delayMs: node.delayMs,
          parentIdx,
          childIdx,
          remote: childIdx < headIdx && remoteReach.has(child.id),
        });
      }
    });
    for (const [index, oid] of (parentsOf.get(node.id) ?? []).entries()) {
      const parent = byOid.get(oid);
      if (parent) pending[index === 0 ? lane : freeLane()] = { child: node, childIdx: parentIdx, parent };
    }
  }
  const workD = first > 0 ? `M ${TRUNK_X} ${head.y} V ${nodes[0]!.y}` : null;
  const width = TRUNK_X * 2 + Math.max(0, pending.length - 1) * LANE_STEP;
  return {
    width,
    height,
    trunkD: trunkEdges.map(e => e.d).join(" "),
    trunkEdges,
    workD,
    headIdx,
    nodes,
    branches,
  };
}
