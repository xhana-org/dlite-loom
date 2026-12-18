import { call } from "./host";

export type Kind = "Entry" | "Role" | "Agent" | "Shared" | "Skill" | "SharedSkill" | "Model" | "Script" | "Docs";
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
  kind: "Thinking" | "MessageLang" | "MessageFormat" | "Script" | "Rule";
  value: string;
  action?: string;
};
export type DocumentNode = {
  id: string;
  kind: Kind;
  name: string;
  /** Docs: a document in the project, from its root; a docs node writes no file of its own. */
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
  /** Role only: turnarounds two worker seats of this role get before a user writes again (5 when unset). */
  peerRoundTrips?: number;
  /** Role only: its seats notify the user when a turn ends (off when unset). */
  notifyDone?: boolean;
};
/** `off` keeps a written note for a model that is not currently checked. */
export type ModelChoice = { provider: string; model: string; effort?: string; when?: string; off?: boolean };
export type Effort = { name: string; when?: string };
export type CatalogModel = { name: string; efforts: Effort[]; when?: string };
export type Provider = { name: string; models: CatalogModel[] };
export type Edge = {
  targetPort?: number;
  sourcePort?: number;
  id: string;
  from: string;
  to: string;
  /** Role to role only: turnarounds two worker seats of these roles get before a user writes again (5 when unset). */
  roundTrips?: number;
};
export type Project = {
  messageDirectory?: string;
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
  /** `reference`: edges that list their target as a document to read; every other edge communicates. */
  edges: { noTarget: Kind[]; noEndpoint: Kind[]; pairs: [Kind, Kind][]; reference: { from: Kind[]; to: Kind[] } };
  orchestrator: { kind: Kind; sendsTo: Kind; receivesFrom: Kind };
};
/** Default block layouts owned by skill_bake (block-templates.json): a kind (or `YamlEntry`) names its layout. */
export type BlockTemplates = {
  layouts: Record<string, WireBlock[]>;
  /** Every heading key an app-made block may carry; empty is allowed too. */
  headings: string[];
  kinds: Partial<Record<Kind | "YamlEntry", string>>;
};
export const templates = () => call<BlockTemplates>("templates");
export const graphRules = () => call<GraphRules>("graph_rules");
/** skill_bake's words per language (locales/<lang>.json): heading key → text, auto slot → lead-in. */
export type SeedWords = { headings: Record<string, string>; slotDescriptions: Partial<Record<AutoSlot, string>> };
export const seedWords = () => call<Record<string, SeedWords>>("seed_words");
export const bake = (project: WireProject, id: string) =>
  call<Result>("bake", { project, id });

/**
 * A translatable field as a `.loom` file holds it: `en` is what bakes, `user_lang` is the text in the
 * document's `lang` and the truth (absent when `lang` is `en`).
 */
export type Words = { en?: string; user_lang?: string };
export type WireBlock =
  | (Omit<TextBlock, "body"> & { body?: Words })
  | (Omit<AutoBlock, "description"> & { description?: Words });
/** A node as skill_bake reads and writes it: words as `Words`, empty fields left out. */
export type WireNode = Omit<DocumentNode, "name" | "description" | "blocks" | "path" | "model" | "stack"> & {
  name?: Words;
  description?: Words;
  blocks?: WireBlock[];
  path?: string;
  model?: string;
  stack?: Item[];
};
export type WireProject = Omit<Project, "nodes" | "edges" | "scripts"> & {
  nodes: WireNode[];
  edges?: Edge[];
  scripts?: Project["scripts"];
};
