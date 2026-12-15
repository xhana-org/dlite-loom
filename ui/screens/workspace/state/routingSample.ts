import entryJson from "../../../assets/node/entry.json" with { type: "json" };
import leadJson from "../../../assets/node/role/orchestrator.json" with { type: "json" };
import workerJson from "../../../assets/node/role/worker.json" with { type: "json" };
import delegateJson from "../../../assets/node/skills/delegate.json" with { type: "json" };
import manageJson from "../../../assets/node/skills/orchestrator-manage.json" with { type: "json" };
import askJson from "../../../assets/node/skills/worker-ask.json" with { type: "json" };
import reportJson from "../../../assets/node/skills/worker-report.json" with { type: "json" };
import pipeline from "../../../assets/node/pipeline.json" with { type: "json" };
import { catalogChoices, defaultCatalog } from "./models.ts";
import type { FileData } from "../../../services/files";
import type { Block, Kind } from "../../../services/bake";

type NodeAsset = { name: string; description: string; blocks: Block[] };

const dataset = pipeline as FileData & { id: string };
export const presetId = dataset.id;
const assets: Record<string, NodeAsset> = {
  entry: entryJson as NodeAsset,
  lead: leadJson as NodeAsset,
  worker: workerJson as NodeAsset,
  delegate: delegateJson as NodeAsset,
  manage: manageJson as NodeAsset,
  ask: askJson as NodeAsset,
  report: reportJson as NodeAsset,
};

export function defaultBlocksFor(kind: Kind, yaml = false): Block[] {
  if (yaml || kind === "Entry") {
    return [
      { id: "b1", kind: "text", heading: "rules", body: "" },
      { id: "b2", kind: "auto", slot: "roles", heading: "roles", description: "" },
      { id: "b3", kind: "auto", slot: "references", heading: "documents", description: "" },
      { id: "b4", kind: "auto", slot: "communication", heading: "communication", description: "" },
      { id: "b5", kind: "auto", slot: "instructions", heading: "instructions", description: "" },
    ];
  }
  if (kind === "Role") {
    return [
      { id: "b1", kind: "text", heading: "역할", body: "" },
      { id: "b2", kind: "text", heading: "규칙", body: "" },
      { id: "b3", kind: "auto", slot: "references", heading: "사용 가능한 스킬", description: "" },
      { id: "b4", kind: "auto", slot: "communication", heading: "통신", description: "" },
      { id: "b5", kind: "auto", slot: "models", heading: "모델 규칙", description: "" },
      { id: "b6", kind: "auto", slot: "instructions", heading: "지시 사항", description: "" },
    ];
  }
  return [
    { id: "b1", kind: "text", heading: "", body: "" },
    { id: "b2", kind: "auto", slot: "references", heading: "참조 문서", description: "" },
    { id: "b3", kind: "auto", slot: "communication", heading: "통신", description: "" },
    { id: "b4", kind: "auto", slot: "instructions", heading: "지시 사항", description: "" },
  ];
}

export function bundledBlockDefault(nodeId: string, blockId: string, kind: Kind, yaml = false): Block | undefined {
  const fromAsset = assets[nodeId]?.blocks.find((b) => b.id === blockId);
  if (fromAsset) return structuredClone(fromAsset);
  return defaultBlocksFor(kind, yaml).find((b) => b.id === blockId);
}

/** The bundled default pipeline loaded from pure JSON assets. */
export function routingSample(): FileData {
  const { project, positions, serial } = structuredClone(dataset);
  project.catalog ??= structuredClone(defaultCatalog);
  for (const node of project.nodes) {
    if (node.kind === "Model") {
      node.choices ??= catalogChoices(project.catalog).map(({ provider, model, effort }) => ({
        provider,
        model,
        ...(effort ? { effort } : {}),
      }));
      continue;
    }
    const asset = assets[node.id];
    if (!asset) continue;
    node.name = asset.name;
    node.description = asset.description;
    node.blocks = structuredClone(asset.blocks);
  }
  return { project, positions, serial };
}
