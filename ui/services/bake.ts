import { invoke } from "@tauri-apps/api/core";

export type Kind = "Entry" | "Role" | "Agent" | "Shared" | "Skill" | "SharedSkill" | "Model";
export type ScriptAction = { id: string; name: string; command?: string; flags: string; args: string };
export type Item = {
  id: string;
  kind: "Thinking" | "Script" | "Rule";
  value: string;
  action?: string;
};
export type DocumentNode = {
  id: string;
  kind: Kind;
  name: string;
  path: string;
  model: string;
  yaml?: boolean;
  key?: string;
  description?: string;
  stack: Item[];
  body?: string;
  /** Role only: ordered ids of stacked skill and model nodes. */
  docked?: string[];
  /** Model only: catalog entries this role may use, each with when to use it. */
  choices?: ModelChoice[];
  /** True once the user renamed the node; otherwise the name follows the first document line. */
  named?: boolean;
};
/** `off` keeps a written note for a model that is not currently checked. */
export type ModelChoice = { provider: string; model: string; effort?: string; when?: string; off?: boolean };
export type Effort = { name: string; when?: string };
export type CatalogModel = { name: string; efforts: Effort[]; when?: string };
export type Provider = { name: string; models: CatalogModel[] };
export type Message = {
  id: string;
  direction: "request" | "response";
  kind: string;
  tag: string;
  skill?: string;
};
export type Edge = {
  targetPort?: number;
  sourcePort?: number;
  id: string;
  from: string;
  to: string;
  request: string;
  response: string;
  reference: boolean;
  communicate: boolean;
  messages: Message[];
};
export type Project = {
  nodes: DocumentNode[];
  edges: Edge[];
  scripts: { id: string; path: string; reference?: boolean; body?: string; actions?: ScriptAction[] }[];
  /** Model definitions shared by every model node, edited as tab-indented text. */
  catalog?: Provider[];
};
export type Result = {
  text: string;
  bindings: string[];
  issues: { code: string; key: string; line: number; column: number }[];
};
export const templates = () =>
  invoke<Readonly<Record<Kind | "YamlEntry", string>>>("templates");
export const bake = (project: Project, id: string) =>
  invoke<Result>("bake", { project, id });
