import { createEffect, createSignal, onSettled, Show } from "solid-js";
import type { Choice } from "../../../services/agents";
import { describe, effortsOf, plan, providerOf, sameChoice, waiting, withModel } from "./agentChoice";
import type { AgentKnown, AgentWait } from "../../../services/terminal";
import * as css from "./AgentPicker.css";

import { agents as catalog, ensureAgents, CustomChoice, ChoiceOptions, forgetEntry, type Part } from "./CustomChoice";

function options(values:readonly string[],current:string,fallback:string){
  return [...new Set(["",...values,current])].map(value=>({value,label:value||fallback}));
}

/**
 * Model → effort for the agent running in this terminal. A pick goes to the agent through its
 * own commands; the picker never starts an agent, and its provider is the running one.
 */
export function AgentPicker(props:{ running:Choice; known:AgentKnown|null; wait:AgentWait|null; disabled:boolean;
  onTrial:(choice:Choice)=>void; onSwitch:(choice:Choice)=>void; onError:(message:string)=>void }){
  const [choice,setChoice]=createSignal<Choice>({...props.running});
  const [typing,setTyping]=createSignal<Part|null>(null);
  const provider=()=>providerOf(catalog(),props.running.provider);
  const efforts=()=>effortsOf(catalog(),choice());
  const model=()=>provider()?.models.find(m=>m.id===choice().model);

  function pick(next:Choice){
    setChoice(()=>next);
    if(plan(props.running,next,provider())==="switch")props.onSwitch(next);
  }
  // Follow what the agent runs, however it was started or switched; a pick made since stays
  // until the running agent changes again.
  createEffect(()=>`${props.running.provider} ${props.running.model} ${props.running.effort}`,()=>{
    if(!sameChoice(props.running,choice()))setChoice(()=>({...props.running}));
  });
  /** Part of the running agent's choice its terminal could not learn: shown as unknown, not as a default. */
  const unknown=(part:"model"|"effort")=>!!props.known&&!props.known[part]&&props.running[part]===""&&choice()[part]==="";
  onSettled(()=>{
    void ensureAgents().catch(()=>props.onError("모델 목록을 읽지 못했습니다."));
  });

  async function forget(part:Part){
    try{
      await forgetEntry(choice(),part);
      setChoice(()=>({...props.running}));
    }catch{props.onError("목록에서 빼지 못했습니다.")}
  }
  const note=()=>{
    const runningName=describe(props.running,provider(),props.known??undefined);
    switch(plan(props.running,choice(),provider())){
      case "switch":return `실행 중: ${runningName} → 전환 대기`;
      case "next":return `실행 중: ${runningName} · 이 CLI는 실행 중에 바꿀 수 없어요`;
      default:return props.wait?`${waiting(props.wait)}: ${runningName}`:`실행 중: ${runningName}`;
    }
  };

  return <div class={css.picker} role="group" aria-label="실행 중인 에이전트의 모델">
    <span class={css.pickerNote}>{provider()?.name??props.running.provider}</span>
    <ChoiceOptions part="model" selected={choice().model} disabled={props.disabled||!!typing()}
      options={options(provider()?.models.map(m=>m.id)??[],choice().model,unknown("model")?"모델 알 수 없음":"CLI 기본 모델")}
      custom removable={model()?.custom} edit={part=>setTyping(()=>part)} remove={forget}
      pick={value=>pick(withModel(catalog(),choice(),value))}/>
    <Show when={efforts()!==null}>
      <ChoiceOptions part="effort" selected={choice().effort} disabled={props.disabled||!!typing()||!choice().model}
        options={options(efforts()??[],choice().effort,unknown("effort")?"effort 알 수 없음":"기본 effort")}
        custom removable={model()?.custom_efforts?.includes(choice().effort)} edit={part=>setTyping(()=>part)} remove={forget}
        pick={effort=>pick({...choice(),effort})}/>
    </Show>
    <Show when={typing()} keyed>{part=>
      <CustomChoice part={part} current={choice()} fixedProvider cancel={()=>setTyping(()=>null)}
        added={next=>{
          setTyping(()=>null);
          const candidate=part==="model"?withModel(catalog(),choice(),next.model):next;
          props.onTrial(candidate);
          pick(candidate);
        }}/> }
    </Show>
    <span class={css.pickerNote}>{note()}</span>
  </div>;
}
