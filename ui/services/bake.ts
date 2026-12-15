import { call } from "./host";

export type Kind = "Entry" | "Role" | "Agent" | "Shared" | "Skill" | "SharedSkill" | "Model" | "Script";
export type AutoSlot = "roles" | "references" | "communication" | "models" | "instructions";
export type TextBlock = { id: string; kind: "text"; heading: string; body: string };
export type AutoBlock = { id: string; kind: "auto"; slot: AutoSlot; heading: string; description: string };
export type Block = TextBlock | AutoBlock;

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
  blocks?: Block[];
  stack: Item[];
  /** Child node IDs in display order. */
  docked?: string[];
  /** Model only: catalog entries this role may use, each with when to use it. */
  choices?: ModelChoice[];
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
export type SlotItem = {
  text: string;
  target?: string;
  kind?: string;
  delivery?: string;
};
export type Result = {
  text: string;
  slots: Record<string, SlotItem[]>;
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
  call<Readonly<Record<Kind | "YamlEntry", Block[]>>>("templates");
export const graphRules = () => call<GraphRules>("graph_rules");
export const bake = (project: Project, id: string) =>
  call<Result>("bake", { project, id });
