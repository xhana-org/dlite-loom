import entry from "../../../assets/paseo/SKILLs.yaml?raw";
import lead from "../../../assets/paseo/RoleOrchestrator.md?raw";
import worker from "../../../assets/paseo/RoleWorker.md?raw";
import delegate from "../../../assets/paseo/paseo/delegate.md?raw";
import manage from "../../../assets/paseo/paseo/orchestrator-manage.yaml?raw";
import ask from "../../../assets/paseo/paseo/worker-ask.yaml?raw";
import report from "../../../assets/paseo/paseo/worker-report.yaml?raw";
import { documentBody } from "./blocks";
import { firstLine } from "./graph.ts";
import { catalogChoices, defaultCatalog } from "./models.ts";
import type { FileData } from "../../../services/files";
import pipeline from "../../../assets/paseo/pipeline.json?raw";

const dataset: FileData & {id:string} = JSON.parse(pipeline);
export const presetId = dataset.id;
const sources: Record<string,string> = { entry, lead, worker, delegate, manage, ask, report };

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
    node.body = documentBody(source,node.path);
    if (node.kind === "Skill") node.name = firstLine(source) ?? node.name;
  }
  return {project,positions,serial};
}
