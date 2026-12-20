import { call } from "./host";

export type Kind = "Entry" | "Role" | "Skill" | "Command" | "Model" | "Script" | "Docs";
export type AutoSlot = "roles" | "references" | "commands" | "scripts" | "communication" | "models" | "instructions";
/** Text the user writes: a title (none for a bare body) and a body, both words; `note` is an editor-only muted line. */
export type TextBlock = { title?: Words; body?: Words; note?: string };
/** Items the graph fills in. No `title` means the slot's own; no `description` means the slot's lead-in. A node holds one per slot. */
export type AutoBlock = { slot: AutoSlot; title?: Words; description?: Words };
export type Block = TextBlock | AutoBlock;
export const isAuto = (b: Block): b is AutoBlock => "slot" in b;
/** Whether two blocks are the same block of a node: auto blocks of one slot. Text blocks are known by their place. */
export const sameBlock = (a: Block, b: Block) => isAuto(a) && isAuto(b) && a.slot === b.slot;

export type ScriptAction = { id: string; name: string; command?: string; flags: string; args: string; notes?: string };
/** One entry of a node's stack, known by its place in it. */
export type Item = {
  kind: "Thinking" | "MessageLang" | "MessageFormat" | "Script" | "Rule";
  value: string;
  action?: string;
};
export type DocumentNode = {
  id: string;
  kind: Kind;
  description?: Words;
  blocks?: Block[];
  stack: Item[];
  /** Child node IDs in display order. */
  docked?: string[];
  /** Command only: the ids of the command documents it reads, in order. */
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
/** An edge, known by its two ends: one edge a way, and one a pair for roles. */
export type Edge = {
  targetPort?: number;
  sourcePort?: number;
  from: string;
  to: string;
  /** Role to role only: turnarounds two worker seats of these roles get before a user writes again (5 when unset). */
  roundTrips?: number;
};
export type Project = {
  messageDirectory?: string;
  nodes: DocumentNode[];
  edges: Edge[];
  scripts: { id: string; path: string; reference?: boolean; actions?: ScriptAction[] }[];
  /** The command documents, each baked as `<id>.md` into the skills of each host whose command node picks it. */
  commands?: DocumentNode[];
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
  /** The command seats read the node by (`xhana read <id>`), when some role's seats read it. */
  read?: string;
};
/** Graph rules owned by skill_bake (graph-rules.json), applied as given. */
export type GraphRules = {
  ports: number;
  /** A kind with `hosts` stacks under them and no edge touches it. `document`: a seat reads it (`xhana read`). */
  kinds: Partial<Record<Kind, { document?: boolean; hosts?: Kind[]; shared?: boolean; perHost?: number }>>;
  /** `referenceFrom`: kinds whose edges list their target as a document to read; every other edge communicates. */
  edges: { noTarget: Kind[]; pairs: [Kind, Kind][]; referenceFrom: Kind[] };
};
/** Default block layouts owned by skill_bake (block-templates.json): a kind names its layout, and each auto slot
 * has its own title and lead-in for a block that holds none, in the words documents bake in. */
export type BlockTemplates = {
  layouts: Record<string, Block[]>;
  slots: Partial<Record<AutoSlot, { title: string; description: string }>>;
  kinds: Partial<Record<Kind, string>>;
};
export const templates = () => call<BlockTemplates>("templates");
export const graphRules = () => call<GraphRules>("graph_rules");
export const bake = (project: Project, id: string) => call<Result>("bake", { project, id });

/** A model a role's model node checked: its key, and the note as it bakes. */
export type RoleModel = { key: string; when?: string };

/** A translatable field: `text` is the truth, as the user wrote it; `en`, filled by the translate step, is what bakes when present. */
export type Words = { text: string; en?: string };
