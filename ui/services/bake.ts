import { call } from "./host";

export type Kind = "Entry" | "Role" | "Agent" | "Shared" | "Skill" | "SharedSkill" | "Model" | "Script";
export type AutoSlot = "roles" | "references" | "communication" | "models" | "instructions";
/**
 * `heading` of an app-made block is a key (`rules`, `role`…) shown in the user's language; only a `custom`
 * block (added by the user) holds its own words there, plus `note`, an editor-only muted line.
 */
export type TextBlock = { id: string; kind: "text"; heading: string; body: string; note?: string; custom?: boolean };
/** `heading` is a key (empty: the slot's own). An empty `description` means the slot's lead-in from the locale. */
export type AutoBlock = { id: string; kind: "auto"; slot: AutoSlot; heading: string; description: string };
export type Block = TextBlock | AutoBlock;

export type ScriptAction = { id: string; name: string; command?: string; flags: string; args: string; notes?: string };
export type Item = {
  id: string;
  kind: "Thinking" | "ReportType" | "Script" | "Rule";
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
/** Default block layouts owned by skill_bake (block-templates.json): a kind (or `YamlEntry`) names its layout. */
export type BlockTemplates = {
  layouts: Record<string, Block[]>;
  /** Every heading key an app-made block may carry; empty is allowed too. */
  headings: string[];
  kinds: Partial<Record<Kind | "YamlEntry", string>>;
};
export const templates = () => call<BlockTemplates>("templates");
export const graphRules = () => call<GraphRules>("graph_rules");
/** skill_bake's words in the user's language (locales/<lang>.json): heading key → text, auto slot → lead-in. */
export type SeedWords = { headings: Record<string, string>; slotDescriptions: Partial<Record<AutoSlot, string>> };
export const seedWords = () => call<SeedWords>("seed_words");
export const bake = (project: Project, id: string) =>
  call<Result>("bake", { project, id });
