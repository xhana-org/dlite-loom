import type { Catalog, Choice, Provider } from "../../../services/agents";
import type { AgentKnown, AgentWait } from "../../../services/terminal";

export const providerOf = (catalog:Catalog|undefined, key:string):Provider|undefined =>
  catalog?.providers.find(p=>p.key===key);

/** Effort levels for the picked model; null when the provider takes no effort at all. */
export function effortsOf(catalog:Catalog|undefined, choice:Choice):string[]|null{
  const provider=providerOf(catalog,choice.provider);
  if(!provider?.effort)return null;
  const model=provider.models.find(m=>m.id===choice.model);
  return model?model.efforts:choice.model?provider.efforts??[]:[];
}

/** Picking a model only changes effort when the target does not offer the current one. */
export function withModel(catalog:Catalog|undefined, previous:Choice, model:string):Choice {
  const next={...previous,model};
  return {...next,effort:effortsOf(catalog,next)?.includes(previous.effort)?previous.effort:""};
}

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

export const describe = (choice:Choice, provider:Provider|undefined, known:AgentKnown={model:true,effort:true}) =>
  [provider?.name??choice.provider, choice.model||(known.model?"기본 모델":"모델 알 수 없음"),
    choice.effort||(known.effort||!provider?.effort?"":"effort 알 수 없음")].filter(Boolean).join(" · ");

/** The picker's note while a switch waits for the agent. */
export const waiting = (wait:AgentWait|null) =>
  wait==="applying"?"전환 중":wait==="busy"?"작업이 끝나면 전환":wait==="draft"?"CLI 입력창이 비면 전환":"";

/** Same provider, model and effort. */
export const sameChoice = (a:Choice|null, b:Choice|null) =>
  a===b||!!a&&!!b&&a.provider===b.provider&&a.model===b.model&&a.effort===b.effort;
