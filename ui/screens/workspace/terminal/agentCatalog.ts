import { createSignal } from "solid-js";
import { loadCatalog, saveChoice, saveEntry, type Catalog, type Choice } from "../../../services/agents";

export type Part = "model" | "effort";

const [agents,setAgents] = createSignal<Catalog>();
export { agents };
let loading:Promise<void>|undefined;
export function ensureAgents(){
  if(agents())return Promise.resolve();
  return loading ??= loadCatalog().then(data=>setAgents(()=>data)).then(()=>{}).finally(()=>{loading=undefined});
}

export async function forgetEntry(choice:Choice, part:Part){
  const {provider,model,effort}=choice;
  const next=await saveEntry({provider,model,effort:part==="effort"?effort:undefined},true);
  setAgents(()=>next);
}

export async function rememberEntry({provider,model,effort}:Choice){
  const next=await saveEntry({provider,model,effort:effort||undefined});
  setAgents(()=>next);
}

/** A provider typed in by the user: one shell command word. */
export async function addProvider(provider:string){
  const next=await saveEntry({provider});
  setAgents(()=>next);
}

/** A choice an agent was just started with goes to the head of the recent list. */
export async function noteRecent(choice:Choice){
  await saveChoice(choice);
  setAgents(await loadCatalog().then(data=>()=>data));
}

/** What the command line takes as one word: letters, digits and . _ - : /, not starting with -. */
export const plainWord=(text:string)=>/^(?!-)[A-Za-z0-9._:/-]{1,128}$/.test(text);
