import type { Project } from "../../../services/bake";
import type { ExportEntry } from "../../../services/bundle";

/** The Script node whose panel can edit `scriptId`: one that holds it, else any Script node. */
export function scriptHost(project: Project, scriptId: string): string | undefined {
  const hosts = project.nodes.filter(n => n.kind === "Script");
  return (hosts.find(n => n.stack.some(i => i.kind === "Script" && i.value === scriptId)) ?? hosts[0])?.id;
}

/** Which field of a script entry the first issue points at. */
export function scriptField(issues: ExportEntry["issues"]): "body" | "path" {
  return issues[0]?.code === "EMPTY_SCRIPT" ? "body" : "path";
}
