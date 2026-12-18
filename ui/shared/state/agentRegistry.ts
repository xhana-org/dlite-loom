import { createSignal } from "solid-js";
import { addAgent, forgetChoice, loadRegistry, modelKeys, onRegistryChanged, refreshAgentOptions, type ConfigOption, type ModelKey, type Registry } from "../../services/agents";

// The agents the app starts and each one's last reported settings: one list for every tab.

const [registry, setRegistry] = createSignal<Registry>();
export { registry };

/** A new list: keys read against the old one are asked again. */
function take(next: Registry) {
  round++;
  asking = new Set();
  setKeys(new Map());
  setRegistry(() => next);
}

let loading: Promise<void> | undefined;
let listening = false;

function watch() {
  if (listening) return;
  listening = true;
  void onRegistryChanged(() => { void refreshRegistry(); });
}

/** Reads the list again (after an install, or a session that reported new settings). */
export function refreshRegistry() {
  watch();
  return loading ??= loadRegistry().then(take).finally(() => { loading = undefined; });
}

export function ensureRegistry() {
  return registry() ? Promise.resolve() : refreshRegistry();
}

/** Probes installed ACP adapter(s) to refresh cached model/effort options. */
export async function refreshOptions(agent?: string, directory?: string | null) {
  watch();
  const next = await refreshAgentOptions(agent, directory);
  take(next);
}

/** A provider typed in by the user: an ACP adapter program. */
export async function addProvider(agent: string) {
  const next = await addAgent(agent);
  take(next);
}

/** What the command line takes as one word: letters, digits and . _ - : /, not starting with -. */
export const plainWord = (text: string) => /^(?!-)[A-Za-z0-9._:/-]{1,128}$/.test(text);

/** Stops offering a value the user typed in for an agent's option. */
export async function forget(agent: string, id: string, value: string) {
  const next = await forgetChoice(agent, id, value);
  take(next);
}

// A model key names one leaf of the model dialog: `agent/model/effort`, or `agent/model` with no effort.

const OPTION_IDS:Record<string,readonly string[]>={
  model:["model"],
  thought_level:["thought_level","reasoning_effort","effort"],
};
/** The option a session offers for `category`, falling back to canonical id only if category is absent. */
export const optionOf=(options:ConfigOption[], category:string)=>
  options.find(o=>o.category===category)
  ?? options.find(o=>!o.category && (OPTION_IDS[category]?.includes(o.id) ?? false));

/** The agent, model and effort picked: model and effort by value, empty for the agent's own default. */
export type Picked={ agent:string; model:string; effort:string };

/** A model key: the agent, its model and the effort when there is one, joined by `/`. */
export const modelKey=(picked:Picked)=>[picked.agent,picked.model,picked.effort].filter(Boolean).join("/");

// How agent_session reads a model key (agent, model, effort, offered), asked once per key and asked
// again whenever the agents report new settings. Keys asked in one tick go out as one request.

const [keys, setKeys] = createSignal<ReadonlyMap<string, ModelKey>>(new Map());
let asking = new Set<string>();
let round = 0;

function ask(key: string) {
  if (asking.has(key)) return;
  const first = asking.size === 0;
  asking.add(key);
  if (!first) return;
  queueMicrotask(() => {
    const batch = [...asking];
    const at = round;
    void modelKeys(batch).then(read => {
      if (at !== round) return;
      setKeys(prev => new Map([...prev, ...read.map(k => [k.key, k] as const)]));
    }).finally(() => { if (at === round) batch.forEach(k => asking.delete(k)); });
  });
}

/** The key as agent_session reads it; undefined until the first answer comes back. */
export function keyOf(key: string): ModelKey | undefined {
  registry();
  const known = keys().get(key);
  if (!known) ask(key);
  return known;
}

/** Asks for the keys now and waits for them. */
export async function readKeys(list: string[]): Promise<ModelKey[]> {
  const read = await modelKeys(list);
  setKeys(prev => new Map([...prev, ...read.map(k => [k.key, k] as const)]));
  return read;
}

/** A key's agent, model and effort as agent_session reads it, once read and when the agent runs here. */
export function pickedOf(key: string): Picked | undefined {
  const k = keyOf(key);
  return k?.agent && k.model ? { agent: k.agent, model: k.model, effort: k.effort ?? "" } : undefined;
}
