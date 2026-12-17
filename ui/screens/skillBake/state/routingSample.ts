import entryJson from "../../../assets/node/entry.json" with { type: "json" };
import leadJson from "../../../assets/node/role/orchestrator.json" with { type: "json" };
import workerJson from "../../../assets/node/role/worker.json" with { type: "json" };
import delegateJson from "../../../assets/node/skills/delegate.json" with { type: "json" };
import manageJson from "../../../assets/node/skills/orchestrator-manage.json" with { type: "json" };
import compactJson from "../../../assets/node/skills/compact.json" with { type: "json" };
import scheduleJson from "../../../assets/node/skills/schedule.json" with { type: "json" };
import askJson from "../../../assets/node/skills/worker-ask.json" with { type: "json" };
import reportJson from "../../../assets/node/skills/worker-report.json" with { type: "json" };
import pipeline from "../../../assets/node/pipeline.json" with { type: "json" };
import { catalogChoices, defaultCatalog } from "./models.ts";
import { defaultBlocksFor } from "./blockTemplates.ts";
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
  compact: compactJson as NodeAsset,
  schedule: scheduleJson as NodeAsset,
  ask: askJson as NodeAsset,
  report: reportJson as NodeAsset,
};

export function bundledBlockDefault(nodeId: string, blockId: string, kind: Kind, yaml = false): Block | undefined {
  const fromAsset = assets[nodeId]?.blocks.find((b) => b.id === blockId);
  if (fromAsset) return structuredClone(fromAsset);
  return defaultBlocksFor(kind, yaml).find((b) => b.id === blockId);
}

/** The bundled default pipeline: the graph from pipeline.json, each node's document (name, description, blocks) from its own asset. */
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
