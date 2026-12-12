import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import { loadCatalog, saveChoice, saveEntry, type Catalog, type Choice } from "../../../services/agents";
import { describe, effortsOf, normalize, plan, providerOf, sameChoice, waiting } from "./agentChoice";
import type { AgentKnown, AgentWait } from "../../../services/terminal";
import * as css from "./Terminal.css";

const CUSTOM = "*custom";

/**
 * Provider → model → effort for the chat composer. Both lists open with a custom entry, so a
 * model released after this build is typed in once and kept. No provider sends text to the shell.
 */
export function AgentPicker(props:{ running:Choice|null; known:AgentKnown|null; wait:AgentWait|null; disabled:boolean; onChange:(choice:Choice|null)=>void;
  onSwitch:(choice:Choice)=>void; onError:(message:string)=>void }){
  const [catalog,setCatalog]=createSignal<Catalog>();
  const [choice,setChoice]=createSignal<Choice|null>(null);
  const [typing,setTyping]=createSignal<"provider"|"model"|null>(null);
  let field!:HTMLInputElement;
  const provider=()=>providerOf(catalog(),choice()?.provider??"");
  const efforts=()=>{const c=choice();return c?effortsOf(catalog(),c):null};
  const model=()=>provider()?.models.find(m=>m.id===choice()?.model);

  function pick(next:Choice|null,save=true){
    setChoice(()=>next);
    props.onChange(next);
    // The agent this window started takes a model or effort change with its own commands now.
    if(next&&save&&plan(props.running,next,providerOf(catalog(),next.provider))==="switch")props.onSwitch(next);
    if(save)void saveChoice(next).catch(()=>props.onError("모델 선택을 저장하지 못했습니다."));
  }
  function applyCatalog(next:Catalog,wanted:Choice|null){
    setCatalog(()=>next);
    const running=props.running;
    pick(running&&sameChoice(wanted,next.choice)?running:normalize(next,wanted),false);
  }
  // Follow what the agent in this terminal runs, however it was started or switched; a pick
  // made since stays until the running agent changes again.
  createEffect(()=>props.running?`${props.running.provider} ${props.running.model} ${props.running.effort}`:"",()=>{
    const running=props.running;
    if(running&&catalog()&&!sameChoice(running,choice()))pick({...running},false);
  });
  /** Part of the running agent's choice its terminal could not learn: shown as unknown, not as a default. */
  const unknown=(part:"model"|"effort")=>{
    const running=props.running, c=choice();
    return !!running&&!!c&&!!props.known&&!props.known[part]&&running.provider===c.provider&&running[part]===""&&c[part]==="";
  };
  onSettled(()=>{
    loadCatalog().then(next=>applyCatalog(next,next.choice),()=>props.onError("모델 목록을 읽지 못했습니다."));
  });

  function startTyping(kind:"provider"|"model"){
    setTyping(()=>kind);
    requestAnimationFrame(()=>field?.focus());
  }
  async function add(){
    const text=field.value.trim();
    const kind=typing();
    if(!text||!kind)return;
    const entry=kind==="provider"?{provider:text}:{provider:choice()!.provider,model:text};
    try{
      const next=await saveEntry(entry);
      setTyping(()=>null);
      const wanted=kind==="provider"?{provider:text,model:"",effort:""}:{provider:entry.provider,model:text,effort:""};
      applyCatalog(next,wanted);
      void saveChoice(choice()).catch(()=>{});
    }catch(reason){
      props.onError(String(reason)==="busy"?"직접 입력 항목이 너무 많습니다. 안 쓰는 항목을 빼 주세요.":
        kind==="provider"?"셸 명령 이름 하나를 입력하세요 (영문·숫자·. _ - : /, 기본 에이전트 이름 제외).":
        "모델 이름은 공백 없이 영문·숫자·. _ - : / 로 입력하세요.");
    }
  }
  async function forget(){
    const c=choice();
    if(!c)return;
    const entry=model()?.custom?{provider:c.provider,model:c.model}:{provider:c.provider};
    try{applyCatalog(await saveEntry(entry,true),entry.model?{...c,model:"",effort:""}:null)}
    catch{props.onError("목록에서 빼지 못했습니다.")}
  }
  const note=()=>{
    const c=choice(), running=props.running;
    if(!c||!running)return "";
    const runningName=describe(running,providerOf(catalog(),running.provider),props.known??undefined);
    switch(plan(running,c,provider())){
      case "switch":return `실행 중: ${runningName} → 전환 대기`;
      case "next":return `실행 중: ${runningName} · 이 변경은 다음 실행부터`;
      case "other":return `실행 중: ${runningName} · 종료 후 보내면 ${provider()?.name??c.provider}로 시작`;
      default:return props.wait?`${waiting(props.wait)}: ${runningName}`:`실행 중: ${runningName}`;
    }
  };

  return <div class={css.picker} role="group" aria-label="에이전트 선택">
    <select aria-label="프로바이더" disabled={props.disabled} onChange={e=>{
      const value=e.currentTarget.value;
      if(value===CUSTOM){startTyping("provider");e.currentTarget.value=choice()?.provider??"";return}
      setTyping(()=>null);
      pick(value?{provider:value,model:"",effort:""}:null);
    }}>
      <option value={CUSTOM}>직접 입력…</option>
      <option value="" selected={!choice()}>셸에 그대로</option>
      <For each={catalog()?.providers??[]}>{p=>
        <option value={p.key} selected={choice()?.provider===p.key}>{p.name}</option>}
      </For>
    </select>
    <select aria-label="모델" disabled={props.disabled||!choice()} onChange={e=>{
      const value=e.currentTarget.value;
      if(value===CUSTOM){startTyping("model");e.currentTarget.value=choice()?.model??"";return}
      setTyping(()=>null);
      // Keep the effort when the new model takes it, so a running agent switches only the model.
      const next={...choice()!,model:value};
      pick({...next,effort:effortsOf(catalog(),next)?.includes(next.effort)?next.effort:""});
    }}>
      <option value={CUSTOM}>직접 입력…</option>
      <option value="" selected={!choice()?.model}>{unknown("model")?"모델 알 수 없음":"CLI 기본 모델"}</option>
      <For each={provider()?.models??[]}>{m=>
        <option value={m.id} selected={choice()?.model===m.id}>{m.id}</option>}
      </For>
      <Show when={choice()?.model&&!model()}>
        <option value={choice()!.model} selected>{choice()!.model}</option>
      </Show>
    </select>
    <Show when={efforts()!==null}>
      <select aria-label="effort" disabled={props.disabled||!choice()?.model||!efforts()?.length}
        title={!choice()?.model?"모델을 고르면 effort를 정할 수 있습니다":undefined}
        onChange={e=>pick({...choice()!,effort:e.currentTarget.value})}>
        <option value="" selected={!choice()?.effort}>{unknown("effort")?"effort 알 수 없음":"기본 effort"}</option>
        <For each={efforts()??[]}>{level=>
          <option value={level} selected={choice()?.effort===level}>{level}</option>}
        </For>
        <Show when={choice()?.effort&&!efforts()?.includes(choice()!.effort)}>
          <option value={choice()!.effort} selected>{choice()!.effort}</option>
        </Show>
      </select>
    </Show>
    <Show when={typing()}>
      <input ref={field} aria-label={typing()==="provider"?"프로바이더 명령 직접 입력":"모델 직접 입력"}
        placeholder={typing()==="provider"?"셸에서 실행할 명령 (예: gemini)":"모델 이름 그대로 (예: claude-opus-6)"}
        spellcheck={false}
        onKeyDown={e=>{
          if(e.isComposing)return;
          if(e.key==="Enter"){e.preventDefault();void add()}
          else if(e.key==="Escape")setTyping(()=>null);
        }}/>
      <button onClick={()=>void add()}>추가</button>
      <button data-quiet onClick={()=>setTyping(()=>null)}>취소</button>
    </Show>
    <Show when={!typing()&&(model()?.custom||(provider()?.custom&&!choice()?.model))}>
      <button data-quiet onClick={()=>void forget()}>목록에서 빼기</button>
    </Show>
    <Show when={note()}><span class={css.pickerNote}>{note()}</span></Show>
  </div>;
}
