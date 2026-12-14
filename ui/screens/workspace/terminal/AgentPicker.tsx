import { Dropdown } from "../../../shared/components/Dropdown";
import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import type { Choice } from "../../../services/agents";
import { describe, effortsOf, plan, providerOf, sameChoice, waiting, withModel } from "./agentChoice";
import type { AgentKnown, AgentWait } from "../../../services/terminal";
import * as css from "./AgentPicker.css";

import { agents as catalog, ensureAgents, CustomChoice, CUSTOM, REMOVE, forgetEntry, type Part } from "./CustomChoice";

/**
 * Model → effort for the agent running in this terminal. A pick goes to the agent through its
 * own commands; the picker never starts an agent, and its provider is the running one. The model
 * list opens with a custom entry, so a model released after this build is typed in once and kept.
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
    <Dropdown aria-label="모델" disabled={props.disabled||!!typing()} onChange={e=>{
      const value=e.currentTarget.value;
      if(value===CUSTOM){setTyping(()=>"model");e.currentTarget.value=choice().model;return}
      pick(withModel(catalog(),choice(),value));
    }}>
      <option value={CUSTOM}>전체 모델명 직접 입력…</option>
      <option value="" selected={!choice().model}>{unknown("model")?"모델 알 수 없음":"CLI 기본 모델"}</option>
      <For each={provider()?.models??[]}>{m=>
        <option value={m.id} selected={choice().model===m.id}>{m.id}</option>}
      </For>
      <Show when={choice().model&&!model()}>
        <option value={choice().model} selected>{choice().model}</option>
      </Show>
    </Dropdown>
    <Show when={efforts()!==null}>
      <Dropdown aria-label="effort" disabled={props.disabled||!!typing()||!choice().model}
        onChange={e=>{
          const effort=e.currentTarget.value;
          if(effort===CUSTOM||effort===REMOVE){
            e.currentTarget.value=choice().effort;
            if(effort===CUSTOM)setTyping(()=>"effort");
            else void forget("effort");
          }else pick({...choice(),effort});
        }}>
        <option value={CUSTOM}>Effort 직접 입력…</option>
        <Show when={model()?.custom_efforts?.includes(choice().effort)}><option value={REMOVE}>이 Effort 빼기</option></Show>
        <option value="" selected={!choice().effort}>{unknown("effort")?"effort 알 수 없음":"기본 effort"}</option>
        <For each={efforts()??[]}>{level=>
          <option value={level} selected={choice().effort===level}>{level}</option>}
        </For>
        <Show when={choice().effort&&!efforts()?.includes(choice().effort)}>
          <option value={choice().effort} selected>{choice().effort}</option>
        </Show>
      </Dropdown>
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
    <Show when={!typing()&&model()?.custom}>
      <button data-quiet onClick={()=>void forget("model")}>목록에서 빼기</button>
    </Show>
    <span class={css.pickerNote}>{note()}</span>
  </div>;
}
