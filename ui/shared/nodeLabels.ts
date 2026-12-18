import type { Kind } from "../services/bake";

export function kindLabel(kind: Kind) {
  return kind === "SharedSkill" ? "Shared Skill" : kind;
}
