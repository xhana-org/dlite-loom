import { createEffect, createSignal } from "solid-js";
import { addAccount, addAgent, allowXhana, forgetChoice, loadRegistry, removeAccount, modelKeys, onRegistryChanged, refreshAgentOptions, type ConfigOption, type ModelKey, type Registry } from "../../services/agents";

// The agents the app starts and each one's last reported settings: one list for every tab.

const [registry, setRegistry] = createSignal<Registry>();
export { registry };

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
  return loading ??= loadRegistry().then(next => { setRegistry(() => next); }).finally(() => { loading = undefined; });
}

export function ensureRegistry() {
  return registry() ? Promise.resolve() : refreshRegistry();
}

/** Probes installed ACP adapter(s) to refresh cached model/effort options. */
export async function refreshOptions(agent?: string, directory?: string | null) {
  watch();
  const next = await refreshAgentOptions(agent, directory);
  setRegistry(() => next);
}

/** On the user's yes: lets `xhana` run without the agent asking, through the agent's own rules file. */
export async function allowXhanaFor(agent: string) {
  const next = await allowXhana(agent);
  setRegistry(() => next);
}

/** One more account of `agent`; the list comes back with the host's registry change. Resolves to its key. */
export async function addAccountFor(agent: string) {
  const account = await addAccount(agent);
  await refreshRegistry();
  return account.key;
}

/** Removes an account and its sign-in. Rejects with `IN_USE` while a session is on it. */
export async function removeAccountOf(account: string) {
  const next = await removeAccount(account);
  setRegistry(() => next);
}

/** A provider typed in by the user: an ACP adapter program. */
export async function addProvider(agent: string) {
  const next = await addAgent(agent);
  setRegistry(() => next);
}

/** What the command line takes as one word: letters, digits and . _ - : / [ ], not starting with -. */
export const plainWord = (text: string) => /^(?!-)[A-Za-z0-9._:/[\]-]{1,128}$/.test(text);

/** Stops offering a value the user typed in for an agent's option. */
export async function forget(agent: string, id: string, value: string) {
  const next = await forgetChoice(agent, id, value);
  setRegistry(() => next);
}

/** The option a session offers for `name` (`model`, `thought_level`): by its id or its category, as agent_session matches it. */
export const optionOf=(options:ConfigOption[], name:string)=>options.find(o=>o.id===name||o.category===name);

/** The agent, model and effort picked: model and effort by value, empty for the agent's own default. */
export type Picked={ agent:string; model:string; effort:string };

/** A model key, one leaf of the model dialog: the agent, its model and the effort when there is one, joined by `/`. */
export const modelKey=(picked:Picked)=>[picked.agent,picked.model,picked.effort].filter(Boolean).join("/");

/** How agent_session reads `keys` (agent, model, effort, offered), read again whenever the keys or the
 * agents change. A failed read waits for the next change. */
export function readModelKeys(keys: () => string[]) {
  const [read, setRead] = createSignal<ReadonlyMap<string, ModelKey>>(new Map());
  createEffect(() => (registry(), JSON.stringify(keys())), list => {
    let live = true;
    const asked = JSON.parse(list) as string[];
    if (asked.length) modelKeys(asked).then(next => { if (live) setRead(new Map(next.map(k => [k.key, k]))); }, () => {});
    return () => { live = false; };
  });
  return read;
}

/** A read key's agent, model and effort, when the agent runs here and the model is not empty. */
export const pickedOf = (k: ModelKey | undefined): Picked | undefined =>
  k?.agent && k.model ? { agent: k.agent, model: k.model, effort: k.effort ?? "" } : undefined;
