import { call } from "./host";

/** Node kinds, as skill_bake names them. A command document (`CommandDoc`) is a page, never a card. */
export type Kind = "Entry" | "Role" | "Skill" | "Docs" | "CommandDoc" | "PluginDoc" | "Command" | "Model";
export type AutoSlot = "roles" | "references" | "commands" | "plugins" | "communication" | "models" | "instructions";
/** A translatable field: `text` is the truth, as the user wrote it; `en`, filled by the translate step, is what bakes when present. */
export type Words = { text: string; en?: string };
/** Text the user writes: a title (none for a bare body) and a body, both words. */
export type TextBlock = { title?: Words; body?: Words };
/** Items the graph fills in. No `title` means the slot's own; no `description` means the slot's lead-in. A node holds one per slot. */
export type AutoBlock = { slot: AutoSlot; title?: Words; description?: Words };
export type Block = TextBlock | AutoBlock;
export const isAuto = (b: Block): b is AutoBlock => "slot" in b;
export const isText = (b: Block): b is TextBlock => !isAuto(b);
/** Whether two blocks are the same block of a node: auto blocks of one slot. The others are known by their place. */
export const sameBlock = (a: Block, b: Block) => isAuto(a) && isAuto(b) && a.slot === b.slot;

/** A place on the canvas, in whole units. A node only stacked on others has none: it sits under its host. */
export type Position = [number, number];
/** Model key (`agent/model/effort`, or `agent/model`) → the user's memo on when the role uses it, in the order written. */
export type Preferences = Record<string, Words>;
export type EntrySettings = { messageDirectory?: string; thinking?: string; rules?: string[] };
export type RoleSettings = {
  messageLang?: string;
  thinking?: string;
  messageFormat?: string;
  notifyDone?: boolean;
  /** Turnarounds two worker seats of this role get before a user writes again (5 when unset). */
  peerRoundTrips?: number;
  rules?: string[];
};
export type DocSettings = { thinking?: string; rules?: string[] };
export type Entry = { position?: Position; blocks?: Block[]; settings?: EntrySettings };
export type Role = {
  position?: Position;
  description?: Words;
  /** What is stacked on it, in order: node paths, and the words of its own lists. */
  stack?: string[];
  /** The command documents it reads, in order. */
  commands?: string[];
  inlineCommands?: string[];
  blocks?: Block[];
  settings?: RoleSettings;
  modelPreferences?: Preferences;
};
export type Doc = { position?: Position; description?: Words; stack?: string[]; blocks?: Block[]; settings?: DocSettings };
/** One of a role's own lists stacked on no role: kept where the user left it, read by no seat. */
export type Loose = { position: Position } & Pick<Role, "commands" | "inlineCommands" | "modelPreferences">;
/** An edge, known by its two ends: one edge a way, and one a pair for roles. */
export type Edge = {
  from: string;
  to: string;
  targetPort?: number;
  sourcePort?: number;
  /** Role to role only: turnarounds two worker seats of these roles get before a user writes again (5 when unset). */
  roundTrips?: number;
};
/** The preset, exactly as the `.toml` file writes it and the host passes it. */
export type Preset = {
  /** What the user calls it; no other preset has it. */
  name?: string;
  entry: Entry;
  roles: Record<string, Role>;
  skills: Record<string, Doc>;
  commands: Record<string, Doc>;
  docs: Record<string, Doc>;
  island?: Loose[];
  edges?: Edge[];
};
export type SlotItem = { text: string; target?: string; kind?: string };
export type Result = {
  text: string;
  slots: Record<string, SlotItem[]>;
  issues: { code: string; key: string; line: number; column: number }[];
  /** The command seats read the node by (`xhana read <path>`), when some role's seats read it. */
  read?: string;
  /** Its fields whose text moved past their English: the description, or a block by its place. They bake from the text. */
  stale?: ("description" | { block: number })[];
};
/** Graph rules owned by skill_bake (graph-rules.json), applied as given. */
export type GraphRules = {
  ports: number;
  /** `stack`: it holds a stack. `holds`: what it reads as its own, stacked or by an edge. `stackOnly`: it belongs to the
   * role it stacks on, so no edge touches it. */
  kinds: Partial<Record<Kind, { stack?: boolean; holds?: Kind[]; stackOnly?: boolean }>>;
  /** `enter`: the source lists the target as a role to take. `talk`: the two communicate, one edge a pair. */
  edges: { enter: [Kind, Kind][]; talk: [Kind, Kind][] };
};
/** Default block layouts owned by skill_bake (block-templates.json): a kind names its layout, and each auto slot
 * has its own title and lead-in for a block that holds none, in the words documents bake in. */
export type BlockTemplates = {
  inlineCommands: string[];
  layouts: Record<string, Block[]>;
  slots: Partial<Record<AutoSlot, { title: string; description: string }>>;
  kinds: Partial<Record<Kind, string>>;
};
export const templates = () => call<BlockTemplates>("templates");
export const graphRules = () => call<GraphRules>("graph_rules");
/** The system preset built into the app: shown, never edited. */
export const extensionBuilder = () => call<Preset>("extension_builder");
/** A plugin on the host with a guide for agents, which a role uses by its name. `review`: the guide waits for the
 * user's approval. `broken`: it cannot be read. `reports`: each session's agent writes the values its view shows. */
export type PresetPlugin = { name: string; description: Words; state: "ready" | "review" | "broken"; reports: boolean };
export const presetPlugins = () => call<PresetPlugin[]>("preset_plugins");
/** Node `path` of unsaved preset `key` as seats would read it once saved. */
export const bake = (key: string, preset: Preset, path: string, workspace?: string) => call<Result>("bake", { key, preset, path, workspace });

/** A model a role prefers: its key, and the note as it bakes. */
export type RoleModel = { key: string; when?: string };
