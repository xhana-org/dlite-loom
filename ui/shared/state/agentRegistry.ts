import { createEffect, createSignal } from "solid-js";
import { addAccount, addAgent, agentInstalled, allowXhana, forgetChoice, loadCatalog, loadRegistry, removeAccount, removeAgent, setAgent, signInAgent, modelKeys, onCatalogChanged, onRegistryChanged, refreshAgentOptions, tryModel, type AgentCatalog, type AgentInfo, type ConfigOption, type ModelKey, type Registry } from "../../services/agents";
import { accountKey, accountName } from "../accounts";
import { closeDialog } from "../interactions/dialog";
import { runInNewTerminal } from "./terminalRun";

// The agents the app starts and each one's last reported settings: one list for every tab.

const [registry, setRegistry] = createSignal<Registry>();
export { registry };
/** An agent to offer: in use, and installed. */
export const usable = (agent: AgentInfo) => agent.on && agent.installed;
/** Every agent's icon, and the agents the ACP registry lists: read once, and again when the host says it changed. */
const [catalog, setCatalog] = createSignal<AgentCatalog>();
export { catalog };

let loading: Promise<void> | undefined;
let listening = false;

function watch() {
  if (listening) return;
  listening = true;
  void onRegistryChanged(() => { void refreshRegistry(); });
  const readCatalog = () => void loadCatalog().then(next => { setCatalog(() => next); }, () => {});
  void onCatalogChanged(readCatalog);
  readCatalog();
}

/** Reads the list again (after a session that reported new settings). */
export function refreshRegistry() {
  watch();
  return loading ??= loadRegistry().then(next => { setRegistry(() => next); }).finally(() => { loading = undefined; });
}

export function ensureRegistry() {
  return registry() ? Promise.resolve() : refreshRegistry();
}

/** Probes installed ACP adapter(s) to refresh cached model/effort options. */
export async function refreshOptions(agent?: string) {
  watch();
  const next = await refreshAgentOptions(agent);
  setRegistry(() => next);
}

/** The installs running now: by agent, what shows the terminal tab of each. */
const [installs, setInstalls] = createSignal<Readonly<Record<string, () => void>>>({});
export const installOf = (agent: string) => installs()[agent];

/** Runs `line`, which brings what `agent` needs first, in a new terminal tab behind what is open, then looks for `agent` again. Rejects like `installAgent`. */
export async function installNeed(agent: string, line: string) {
  const ok = await runFor(agent, line);
  try {
    const next = await refreshAgentOptions(agent);
    setRegistry(() => next);
    if (!ok) throw "install_failed";
  } finally { finished(agent); }
}

/** Runs `line` for `agent` in a new terminal tab; resolves to whether it went well once it is done. */
function runFor(agent: string, command: string) {
  return new Promise<boolean>((done, reject) => {
    const show = runInNewTerminal({ command, done });
    if (show) setInstalls(all => ({ ...all, [agent]: show }));
    else reject("terminal");
  });
}
const finished = (agent: string) => setInstalls(({ [agent]: _, ...rest }) => rest);

/** Runs `agent`'s install line, for the first time or again to update it, in a new terminal tab behind what is open; once it is done, reads whether
 * the agent is installed, and its options, and keeps the time unless the shell said the line failed. One installed is in use from then on. Rejects with `terminal` with no tab to run in; when it is still not found, `install_failed` if the line failed or was cut short, else `install`. */
export async function installAgent(agent: string, command: string) {
  const ok = await runFor(agent, command);
  try {
    const next = await refreshAgentOptions(agent);
    setRegistry(() => next);
    const now = next.agents.find(a => a.key === agent);
    if (!now?.installed) throw ok ? "install" : "install_failed";
    if (ok) await agentInstalled(agent);
    if (!now.on) await changeAgent(agent, { enabled: true });
  } finally { finished(agent); }
}

/** Every account of every agent, as the user reads and picks one: `value` its key, `label` its name (`Claude:1`). */
export const accounts = () => (registry()?.agents ?? []).flatMap(agent =>
  agent.accounts.map(n => ({ value: accountKey(agent.key, n), label: accountName(agent.name, n), n, agent })));
/** The account `key` by its name; one no longer there by its key. */
export const accountLabel = (key: string) => accounts().find(a => a.value === key)?.label ?? key;

/** On the user's yes: lets `xhana` run without the agent asking, through the agent's own rules file. */
export async function allowXhanaFor(agent: string) {
  const next = await allowXhana(agent);
  setRegistry(() => next);
}

/** One more account of `agent`; the list comes back with the host's registry change. Resolves to its key. */
export async function addAccountFor(agent: string) {
  const account = await addAccount(agent);
  await refreshRegistry();
  return account;
}

/** Removes an account and its sign-in. Rejects with `IN_USE` while a session is on it. */
export async function removeAccountOf(account: string) {
  const next = await removeAccount(account);
  setRegistry(() => next);
}

/** Has the app start an agent it did not before; resolves to its key. */
export async function addProvider(which: Parameters<typeof addAgent>[0]) {
  const key = await addAgent(which);
  await refreshRegistry();
  return key;
}

/** Signs in to `agent`: with its command line in a new terminal, when the app knows one, else by its way `way`. Then reads its options. */
export async function signInProvider(agent: string, way?: string) {
  const command = registry()?.agents.find(a => a.key === agent)?.login;
  const typed = command ? { command, account: agent } : await signInAgent(agent, way ?? "");
  if (typed) await new Promise<boolean>((done, reject) => {
    const show = runInNewTerminal({ ...typed, done });
    if (show) { closeDialog("settings"); show(); } else reject("terminal");
  });
  await refreshOptions(agent);
}

/** Changes what the user decides of `agent`. */
export async function changeAgent(agent: string, change: Parameters<typeof setAgent>[1]) {
  const next = await setAgent(agent, change);
  setRegistry(() => next);
}

/** Takes away a provider the user added. */
export async function removeProvider(agent: string) {
  await removeAgent(agent);
  await refreshRegistry();
}

/** Asks `agent` for a model by its ID as typed; resolves to the model it is on, listed by then. */
export async function askModel(agent: string, model: string) {
  const on = await tryModel(agent, model);
  await refreshRegistry();
  return on;
}


/** Stops offering a value the user typed in for an agent's option. */
export async function forget(agent: string, id: string, value: string) {
  const next = await forgetChoice(agent, id, value);
  setRegistry(() => next);
}

/** The option a session offers for `name` (`model`, `thought_level`): by its id or its category, as agent_session matches it. */
export const optionOf=(options:ConfigOption[], name:string)=>options.find(o=>o.id===name||o.category===name);

/** The efforts `model` takes: empty when none, undefined when its agent has not said yet. */
export const effortsOf=(options:ConfigOption[], model:string)=>optionOf(options,"model")?.choices?.find(c=>c.value===model)?.efforts;

/** The agent, model and effort picked: model and effort by value, empty for the agent's own default. */
export type Picked={ agent:string; model:string; effort:string };

/** A model key, one leaf of the model dialog: the agent, its model and the effort when there is one, joined by `/`. */
export const modelKey=(picked:Picked)=>[picked.agent,picked.model,picked.effort].filter(Boolean).join("/");

/** What the user last used with `agent`. */
export const lastOf = (agent: string) => pickedOf(registry()?.last_used.models.find(k => k.agent === agent));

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
