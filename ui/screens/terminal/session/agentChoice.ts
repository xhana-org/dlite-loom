import type { Catalog, Choice, Provider } from "../../../services/agents";
import type { AgentWait } from "../../../services/terminal";

export const providerOf = (catalog:Catalog|undefined, key:string):Provider|undefined =>
  catalog?.providers.find(p=>p.key===key);

/**
 * What a pick does to the running agent: nothing changes, the CLI switches with its own commands
 * (right away, or once it is idle), or the CLI has no command for it.
 */
export function plan(running:Choice, choice:Choice, provider:Provider|undefined):"same"|"switch"|"next"{
  if(running.model===choice.model&&running.effort===choice.effort)return "same";
  const model=running.model===choice.model||choice.model!==""&&!!provider?.switch_model;
  const effort=running.effort===choice.effort||choice.effort!==""&&!!provider?.switch_effort;
  return model&&effort?"switch":"next";
}

/** What a switch to the running agent still waits for, in words. */
export const waiting = (wait:AgentWait|null) =>
  wait==="applying"?"전환 중":wait==="busy"?"작업이 끝나면 전환":wait==="draft"?"CLI 입력창이 비면 전환":"";

