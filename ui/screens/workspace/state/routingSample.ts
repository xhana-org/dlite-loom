import entry from "../../../assets/paseo/SKILLs.yaml?raw";
import lead from "../../../assets/paseo/RoleOrchestrator.md?raw";
import worker from "../../../assets/paseo/RoleWorker.md?raw";
import delegate from "../../../assets/paseo/paseo/delegate.md?raw";
import manage from "../../../assets/paseo/paseo/orchestrator-manage.yaml?raw";
import ask from "../../../assets/paseo/paseo/worker-ask.yaml?raw";
import report from "../../../assets/paseo/paseo/worker-report.yaml?raw";
import { firstLine } from "./graph.ts";
import { catalogChoices, defaultCatalog } from "./models.ts";
import type { FileData } from "../../../services/files";
import type { Project } from "../../../services/bake";
import { seedDocuments } from "../../../services/bake";
import { native } from "../../../services/external";
import pipeline from "../../../assets/paseo/pipeline.json?raw";

const dataset: FileData & {id:string} = JSON.parse(pipeline);
export const presetId = dataset.id;
const sources: Record<string,string> = { entry, lead, worker, delegate, manage, ask, report };

/** The bundled Paseo pipeline; its documents hold their original text until `seededSample` adds the generated sections. */
export function routingSample(): FileData {
  const {project,positions,serial} = structuredClone(dataset);
  project.catalog ??= structuredClone(defaultCatalog);
  for (const node of project.nodes) {
    if (node.kind === "Model") {
      node.choices ??= catalogChoices(project.catalog).map(({provider,model,effort}) =>
        ({provider,model,...(effort ? {effort} : {})}));
      continue;
    }
    const source = sources[node.id];
    if (source === undefined) continue;
    node.body = source;
    if (node.kind === "Skill") node.name = firstLine(source) ?? node.name;
  }
  return {project,positions,serial};
}

/** Bodies for the bundled documents with the generated sections, by node ID; empty outside the desktop app. */
export async function seededBodies(project: Project): Promise<Record<string,string>> {
  const nodes = project.nodes.filter(n => Object.hasOwn(sources,n.id) && n.body === sources[n.id]);
  if (!native || !nodes.length) return {};
  const bodies = await seedDocuments(nodes.map(n => [n.body!, n.path]), true);
  return Object.fromEntries(nodes.map((n,i) => [n.id, bodies[i]!]));
}

export async function seededSample(): Promise<FileData> {
  const data = routingSample();
  const bodies = await seededBodies(data.project);
  for (const node of data.project.nodes) node.body = bodies[node.id] ?? node.body;
  return data;
}
