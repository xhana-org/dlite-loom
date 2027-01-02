import { call } from "./host";

/** Node kinds, as skill_bake names them. A command (`CommandDoc`) and a plugin (`PluginDoc`) are pages, never cards. */
export type Kind = "Entry" | "Role" | "Skill" | "Docs" | "CommandDoc" | "PluginDoc" | "Command" | "Plugin" | "Model";
export type AutoSlot = "skills" | "docs" | "commands" | "plugins" | "roles" | "communication" | "instructions";
/** A translatable field: `text` is the truth, as the user wrote it; `en`, filled by the translate step, is what bakes when present. */
export type Words = { text: string; en?: string };
/** Text the user writes: a title (none for a bare body) and a body, both words. */
export type TextBlock = { title?: Words; body?: Words };
/** What the graph fills in at the end of a document, in this order. */
export const AUTO_SLOTS: readonly AutoSlot[] = ["skills", "docs", "commands", "plugins", "roles", "communication", "instructions"];

/** A place on the canvas, in whole units. A node only stacked on others has none: it sits under its host. */
export type Position = [number, number];
/** One preferred model on a role's model node: its key and an optional note describing when to use it. */
export type ModelPref = { key: string; note?: string };
/** Model preferences (`agent/model/effort`, or `agent/model`) with optional usage notes, in the user's order. */
export type Preferences = ModelPref[];
export type EntrySettings = { messageDirectory?: string; thinking?: string };
export type RoleSettings = {
  execution?: { runtime:string; workspace:string };
  messageLang?: string;
  thinking?: string;
  messageFormat?: string;
  notifyDone?: boolean;
  /** Turnarounds two worker seats of this role get before a user writes again (5 when unset). */
  peerRoundTrips?: number;
  /** Its seats talk with the app's extension builder. */
  builder?: boolean;
};
export type DocSettings = { thinking?: string };
export type Entry = { position?: Position; stack?: string[]; blocks?: TextBlock[]; settings?: EntrySettings };
export type Role = {
  position?: Position;
  description?: Words;
  /** What is stacked on it, in order, by path. */
  stack?: string[];
  blocks?: TextBlock[];
  settings?: RoleSettings;
};
export type Doc = { position?: Position; description?: Words; stack?: string[]; blocks?: TextBlock[]; settings?: DocSettings;
  /** A docs node: where the user's own document is on the host. */
  path?: string };
/** How a picked command comes to the role: `inline`, its document comes with the role's own. */
export type CommandPick = { inline?: boolean };
/** The nodes that hold a list: the app's commands a role runs, by id; the plugins it uses, by name; the models pointed out
 * when the user picks one for it. `all`: every command the app has is picked. */
export type CommandList = { position?: Position; all?: boolean; commands: Record<string, CommandPick> };
export type PluginList = { position?: Position; plugins: string[] };
export type ModelList = { position?: Position; modelPref: Preferences };
/** An edge, known by its two ends: one edge a way, and one a pair for roles. */
export type Edge = {
  from: string;
  to: string;
  targetPort?: number;
  sourcePort?: number;
  /** Role to role only: turnarounds two worker seats of these roles get before a user writes again (5 when unset). */
  roundTrips?: number;
};
/** The preset, exactly as the host passes it. The lists are each by their path. */
export type Preset = {
  /** What the user calls it; no other preset has it. */
  name?: string;
  /** Optional short description of this preset, stored in `.loom`. */
  description?: string;
  entry: Entry;
  roles: Record<string, Role>;
  skills: Record<string, Doc>;
  docs: Record<string, Doc>;
  commands: Record<string, CommandList>;
  plugins: Record<string, PluginList>;
  models: Record<string, ModelList>;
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
/** The app's own words around a user's, from skill_bake: a kind names its layout of default blocks
 * (block-templates.json), and each auto slot has its title and lead-in (inject.json), the same in every document. */
export type BlockTemplates = {
  layouts: Record<string, TextBlock[]>;
  slots: Partial<Record<AutoSlot, { title: string; description: string }>>;
  kinds: Partial<Record<Kind, string>>;
};
export const templates = () => call<BlockTemplates>("templates");
export const graphRules = () => call<GraphRules>("graph_rules");
/** A plugin on the host with something to say to agents, which a role uses by its name. `review`: the user did not let it run
 * yet. `broken`: its `plugin.toml` cannot be read. `has_view`: it has something to show. */
export type PresetPlugin = { name: string; description: Words; state: "ready" | "review" | "broken"; has_view: boolean };
export const presetPlugins = () => call<PresetPlugin[]>("preset_plugins");
/** Node `path` of unsaved preset `key` as seats would read it once saved. */
export const bake = (key: string, preset: Preset, path: string) => call<Result>("bake", { key, preset, path });
