import type { Kind } from "../services/bake";

export function kindLabel(kind: Kind) {
  return kind === "Shared" ? "Skill" : kind === "SharedSkill" ? "Shared Skill" : kind;
}
