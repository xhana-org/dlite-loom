import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import { loadCatalog, saveEntry, type Catalog, type Choice } from "../../../services/agents";
import { describe, effortsOf, plan, providerOf, sameChoice, waiting } from "./agentChoice";
import type { AgentKnown, AgentWait } from "../../../services/terminal";
import * as css from "./Terminal.css";

const CUSTOM = "*custom";

/**
 * Model → effort for the agent running in this terminal. A pick goes to the agent through its
 * own commands; the picker never starts an agent, and its provider is the running one. The model
 * list opens with a custom entry, so a model released after this build is typed in once and kept.
 */
export function AgentPicker(props:{ running:Choice; known:AgentKnown|null; wait:AgentWait|null; disabled:boolean;
  onSwitch:(choice:Choice)=>void; onError:(message:string)=>void }){
  const [catalog,setCatalog]=createSignal<Catalog>();
  const [choice,setChoice]=createSignal<Choice>({...props.running});
  const [typing,setTyping]=createSignal(false);
  let field!:HTMLInputElement;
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
    loadCatalog().then(next=>setCatalog(()=>next),()=>props.onError("모델 목록을 읽지 못했습니다."));
  });

  function startTyping(){
    setTyping(()=>true);
    requestAnimationFrame(()=>field?.focus());
  }
  async function add(){
    const text=field.value.trim();
    if(!text)return;
    try{
      setCatalog(await saveEntry({provider:props.running.provider,model:text}));
      setTyping(()=>false);
      pick({...choice(),model:text,effort:""});
    }catch(reason){
      props.onError(String(reason)==="busy"?"직접 입력 항목이 너무 많습니다. 안 쓰는 항목을 빼 주세요.":
        "모델 이름은 공백 없이 영문·숫자·. _ - : / 로 입력하세요.");
    }
  }
  async function forget(){
    const c=choice();
    try{
      setCatalog(await saveEntry({provider:c.provider,model:c.model},true));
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
    <select aria-label="모델" disabled={props.disabled} onChange={e=>{
      const value=e.currentTarget.value;
      if(value===CUSTOM){startTyping();e.currentTarget.value=choice().model;return}
      setTyping(()=>false);
      // Keep the effort when the new model takes it, so the agent switches only the model.
      const next={...choice(),model:value};
      pick({...next,effort:effortsOf(catalog(),next)?.includes(next.effort)?next.effort:""});
    }}>
      <option value={CUSTOM}>직접 입력…</option>
      <option value="" selected={!choice().model}>{unknown("model")?"모델 알 수 없음":"CLI 기본 모델"}</option>
      <For each={provider()?.models??[]}>{m=>
        <option value={m.id} selected={choice().model===m.id}>{m.id}</option>}
      </For>
      <Show when={choice().model&&!model()}>
        <option value={choice().model} selected>{choice().model}</option>
      </Show>
    </select>
    <Show when={efforts()!==null}>
      <select aria-label="effort" disabled={props.disabled||!choice().model||!efforts()?.length}
        title={!choice().model?"모델을 고르면 effort를 정할 수 있습니다":undefined}
        onChange={e=>pick({...choice(),effort:e.currentTarget.value})}>
        <option value="" selected={!choice().effort}>{unknown("effort")?"effort 알 수 없음":"기본 effort"}</option>
        <For each={efforts()??[]}>{level=>
          <option value={level} selected={choice().effort===level}>{level}</option>}
        </For>
        <Show when={choice().effort&&!efforts()?.includes(choice().effort)}>
          <option value={choice().effort} selected>{choice().effort}</option>
        </Show>
      </select>
    </Show>
    <Show when={typing()}>
      <input ref={field} aria-label="모델 직접 입력" placeholder="모델 이름 그대로 (예: claude-opus-6)" spellcheck={false}
        onKeyDown={e=>{
          if(e.isComposing)return;
          if(e.key==="Enter"){e.preventDefault();void add()}
          else if(e.key==="Escape")setTyping(()=>false);
        }}/>
      <button onClick={()=>void add()}>추가</button>
      <button data-quiet onClick={()=>setTyping(()=>false)}>취소</button>
    </Show>
    <Show when={!typing()&&model()?.custom}>
      <button data-quiet onClick={()=>void forget()}>목록에서 빼기</button>
    </Show>
    <span class={css.pickerNote}>{note()}</span>
  </div>;
}
