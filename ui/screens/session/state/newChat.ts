import type { Project } from "../../../services/bake";

/** 역할의 모델 노드에서 켠 모델 하나 — provider는 에이전트 키(claude, codex, …), 빈 effort는 에이전트 기본. */
export interface RoleModel { provider: string; model: string; effort: string; when?: string }
/** 프로젝트의 역할 하나. key는 bake가 라우팅에 쓰는 이름(키가 비면 노드 이름). */
export interface ChatRole { key: string; name: string; models: RoleModel[] }

/** 단독 세션. 이 키의 역할 노드는 목록에서 빠진다. */
export const STANDALONE = "standalone";

/** Entry 노드와 엣지로 바로 이어진 역할 노드들과, 각 역할 아래 모델 노드에서 켠 모델. 같은 키는 처음 것만. */
export function chatRoles(project: Pick<Project, "nodes" | "edges">): ChatRole[] {
  const entries = new Set(project.nodes.filter((n) => n.kind === "Entry").map((n) => n.id));
  const linked = new Set(project.edges.flatMap((e) =>
    entries.has(e.from) ? [e.to] : entries.has(e.to) ? [e.from] : []));
  const roles: ChatRole[] = [];
  for (const node of project.nodes) {
    if (node.kind !== "Role" || !linked.has(node.id)) continue;
    // The same key skill_bake addresses the role by: its own key, else its name as it bakes.
    const key = node.key?.trim() || (node.name.en || node.name.text).trim();
    if (!key || key === STANDALONE || roles.some((role) => role.key === key)) continue;
    const models = (node.docked ?? [])
      .map((id) => project.nodes.find((n) => n.id === id))
      .filter((n) => n?.kind === "Model")
      .flatMap((n) => n?.choices ?? [])
      .filter((c) => !c.off && c.provider && c.model)
      .map((c) => ({ provider: c.provider, model: c.model, effort: c.effort ?? "", when: c.when }));
    roles.push({ key, name: node.name.text.trim() || key, models });
  }
  return roles;
}
