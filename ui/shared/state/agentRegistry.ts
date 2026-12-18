import { createSignal } from "solid-js";
import { addAgent, forgetChoice, loadRegistry, onRegistryChanged, refreshAgentOptions, type AgentInfo, type ConfigOption, type Registry } from "../../services/agents";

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

/** A provider typed in by the user: an ACP adapter program. */
export async function addProvider(agent: string) {
  const next = await addAgent(agent);
  setRegistry(() => next);
}

/** What the command line takes as one word: letters, digits and . _ - : /, not starting with -. */
export const plainWord = (text: string) => /^(?!-)[A-Za-z0-9._:/-]{1,128}$/.test(text);

/** Stops offering a value the user typed in for an agent's option. */
export async function forget(agent: string, id: string, value: string) {
  const next = await forgetChoice(agent, id, value);
  setRegistry(() => next);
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

/** A model key as its parts, by the rule agent_session's `split_model_key` opens a seat with: the
 * last part is the effort when the agent lists it, or reports no effort at all. */
export function pickedOf(key:string, options:(agent:string)=>ConfigOption[]):Picked|undefined{
  const at=key.indexOf("/");
  const agent=key.slice(0,at), rest=key.slice(at+1);
  if(at<1||!rest.trim())return undefined;
  const cut=rest.lastIndexOf("/");
  const effort=rest.slice(cut+1), efforts=optionOf(options(agent),"thought_level");
  return cut>0&&effort&&(!efforts||efforts.choices?.some(c=>c.value===effort))
    ?{agent,model:rest.slice(0,cut),effort}
    :{agent,model:rest,effort:""};
}

/** Whether some agent offers the leaf a key names: an agent whose lists have not been reported yet
 * offers whatever is asked of it. */
export function offers(key:string, agents:AgentInfo[], options:(agent:string)=>ConfigOption[]){
  const picked=pickedOf(key,options);
  if(!picked||!agents.some(a=>a.key===picked.agent))return false;
  const lists=(category:string, value:string)=>{
    const choices=optionOf(options(picked.agent),category)?.choices;
    return !choices?.length||choices.some(c=>c.value===value);
  };
  return lists("model",picked.model)&&(!picked.effort||lists("thought_level",picked.effort));
}
