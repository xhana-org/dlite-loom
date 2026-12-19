import { call } from "./host";

export type Kind = "Entry" | "Role" | "Skill" | "SharedSkill" | "Model" | "Script" | "Docs";
export type AutoSlot = "roles" | "references" | "communication" | "models" | "instructions";
/**
 * `heading` of an app-made block is a key (`rules`, `role`…) shown in the user's language; only a `custom`
 * block (added by the user) holds its own words there, plus `note`, an editor-only muted line.
 */
export type TextBlock = { id: string; kind: "text"; heading: string; body?: Words; note?: string; custom?: boolean };
/** `heading` is a key (empty: the slot's own). No `description` means the slot's lead-in from the locale. */
export type AutoBlock = { id: string; kind: "auto"; slot: AutoSlot; heading: string; description?: Words };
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
  name: Words;
  /** The format it is written in, where its kind lets it pick one; Markdown when unset. Where it is written
   * follows from its kind, its id and where it stacks (graph rules). */
  format?: Format;
  key?: string;
  description?: Words;
  blocks?: Block[];
  stack: Item[];
  /** Child node IDs in display order. */
  docked?: string[];
  /** Shared skill only: its documents, each baked as `<id>.md` into the skills of each host that picks it. */
  docs?: DocumentNode[];
  /** A host of the shared skill: the ids of its documents this host reads, in order. */
  picks?: string[];
  /** Model only: the models checked for the role it is stacked on. */
  models?: ModelEntry[];
  /** Role only: turnarounds two worker seats of this role get before a user writes again (5 when unset). */
  peerRoundTrips?: number;
  /** Role only: its seats notify the user when a turn ends (off when unset). */
  notifyDone?: boolean;
};
/** A checked model: `key` is the model dialog's leaf, `agent/model/effort` (`agent/model` with no effort);
 * `when` is the user's note on when the role suits it. A key no agent offers stays as written. */
export type ModelEntry = { key: string; when?: Words };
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
export type Format = "markdown" | "yaml" | "txt";
/** Graph rules owned by skill_bake (graph-rules.json), applied as given. */
export type GraphRules = {
  ports: number;
  /** A kind with `hosts` stacks under them and no edge touches it. `file` is where a node standing free is
   * written and `stacked` where it is written for each host, `{id}`, `{key}` and `{host}` filled in; `format`
   * fixes the format, `formats` lets a node pick its own. */
  kinds: Partial<Record<Kind, {
    file?: string; stacked?: string; format?: Format; formats?: boolean;
    hosts?: Kind[]; shared?: boolean; perHost?: number;
  }>>;
  /** `referenceFrom`: kinds whose edges list their target as a document to read; every other edge communicates. */
  edges: { noTarget: Kind[]; pairs: [Kind, Kind][]; referenceFrom: Kind[] };
};
/** Default block layouts owned by skill_bake (block-templates.json): a kind names its layout. */
export type BlockTemplates = {
  layouts: Record<string, Block[]>;
  kinds: Partial<Record<Kind, string>>;
};
export const templates = () => call<BlockTemplates>("templates");
export const graphRules = () => call<GraphRules>("graph_rules");
/** skill_bake's words per language (locales/<lang>.json): heading key → text, auto slot → lead-in. */
export type SeedWords = { headings: Record<string, string>; slotDescriptions: Partial<Record<AutoSlot, string>> };
export const seedWords = () => call<Record<string, SeedWords>>("seed_words");
export const bake = (project: Project, id: string) => call<Result>("bake", { project, id });

/** A model a role's model node checked: its key, and the note as it bakes. */
export type RoleModel = { key: string; when?: string };

/** A translatable field: `text` is the truth, as the user wrote it; `en`, filled by the translate step, is what bakes when present. */
export type Words = { text: string; en?: string };
