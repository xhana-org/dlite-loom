import { invoke } from "@tauri-apps/api/core";

export type Kind = "Entry" | "Role" | "Agent" | "Shared" | "Skill" | "SharedSkill" | "Model" | "Script";
export type ScriptAction = { id: string; name: string; command?: string; flags: string; args: string; notes?: string };
export type Item = {
  id: string;
  kind: "Thinking" | "ReportLang" | "DelegateLang" | "ReportType" | "Script" | "Rule";
  value: string;
  action?: string;
  origin?: string;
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
  promptDefaults?: Record<string,string>;
  /** Child node IDs in display order. */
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
  reportDirectory?: string;
  nodes: DocumentNode[];
  edges: Edge[];
  scripts: { id: string; path: string; reference?: boolean; body?: string; actions?: ScriptAction[] }[];
  /** Model definitions shared by every model node, edited as tab-indented text. */
  catalog?: Provider[];
};
/** A span of the template source in UTF-16 units; `key` marks a top-level tag or block. */
export type SourceBlock = {
  start: number;
  end: number;
  key?: string;
  /** The editable heading in front of a generated collection; a YAML heading stays one `key:` line. */
  prompt?: { start: number; end: number; yaml: boolean };
};
export type Result = {
  text: string;
  rows: {start:number; end:number; target:string|null; kind:string|null; delivery?:string}[][];
  /** The n-th keyed block renders as bindings[n]. */
  bindings: string[];
  blocks: SourceBlock[];
  issues: { code: string; key: string; line: number; column: number }[];
};
/** Graph rules owned by skill_bake (graph-rules.json), applied as given. */
export type GraphRules = {
  ports: number;
  children: Partial<Record<Kind, { hosts: Kind[]; shared?: boolean; perHost?: number; orchestrator?: boolean }>>;
  edges: { noTarget: Kind[]; noEndpoint: Kind[]; pairs: [Kind, Kind][] };
  orchestrator: { kind: Kind; sendsTo: Kind; receivesFrom: Kind };
};
export const templates = () =>
  invoke<Readonly<Record<Kind | "YamlEntry", string>>>("templates");
/** Document bodies for existing files: each text followed by the generated sections. */
export const seedDocuments = (documents: [text: string, path: string][], preset: boolean) =>
  invoke<string[]>("seed_documents", { documents, preset });
export const graphRules = () => invoke<GraphRules>("graph_rules");
export const bake = (project: Project, id: string) =>
  invoke<Result>("bake", { project, id });
