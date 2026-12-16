import ChevronRight from "@lucide/solid/icons/chevron-right";
import RotateCw from "@lucide/solid/icons/rotate-cw";
import X from "@lucide/solid/icons/x";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { AgentInfo, Choice, ConfigOption } from "../../../services/agents";
import { ProviderIcon } from "../../../shared/components/ProviderIcon";
import { addProvider, plainWord } from "../state/agentRegistry";
import * as css from "./ModelPicker.css";

const problems:Record<string,string>={
  word:"공백 없이 영문, 숫자, . _ - : / 로 128자 이내 (첫 글자 - 불가)",
  choice:"이 이름은 쓸 수 없습니다.",
  busy:"목록이 가득 찼습니다.",
};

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

/** A value as its option names it. */
export function choiceName(option:ConfigOption|undefined, value:string){
  return option?.choices?.find(c=>c.value===value)?.name??value;
}

/** One line that takes a name as soon as it is typed; Enter adds it. `blank` lets Enter go with
 * nothing typed. */
function AddLine(props:{label:string; disabled:boolean; step:string; blank?:boolean; add:(text:string)=>Promise<void>}){
  const [problem,setProblem]=createSignal("");
  async function commit(field:HTMLInputElement){
    const text=field.value.trim();
    if(!text&&!props.blank)return;
    if(text&&!plainWord(text)){setProblem(()=>problems.word!);return}
    try{
      await props.add(text);
      field.value="";
      setProblem(()=>"");
    }catch(e){setProblem(()=>problems[String(e)]??(typeof e==="string"&&e?e:"추가하지 못했습니다."))}
  }
  return <li class={css.add}>
    <input aria-label={props.label} placeholder={"+ "+props.label} disabled={props.disabled} data-step={props.step}
      spellcheck={false} autocapitalize="none" autocomplete="off"
      onInput={()=>setProblem(()=>"")}
      onKeyDown={e=>{
        if(e.isComposing)return;
        if(e.key==="Enter"){e.preventDefault();e.stopPropagation();void commit(e.currentTarget)}
        if(e.key==="Escape"&&e.currentTarget.value){e.preventDefault();e.stopPropagation();e.currentTarget.value=""}
      }}/>
    <Show when={problem()}><span role="alert">{problem()}</span></Show>
  </li>;
}

/** The model for a session, as three panes that slide two at a time: providers and models
 * first; a model slides them over to models and efforts. Lists are each agent's own settings, and
 * anything it does not list can be typed in. Opens centred on `anchor`, and from the bottom on a
 * phone. With `provider` (a running agent, which cannot change) it opens on models and efforts only. */
export function ModelPicker(props:{
  agents:AgentInfo[]; options:(agent:string)=>ConfigOption[]; picked:Picked; disabled:boolean; anchor:()=>HTMLElement;
  provider?:string;
  bind:(open:()=>void)=>void;
  /** Applies a pick; resolves to the agent's refusal, or null. */
  pick:(picked:Picked)=>Promise<string|null>;
  remove:(agent:string, category:string, value:string)=>void;
  /** Re-probes ACP adapters for model/effort options (manual reset button). */
  refresh?:(agent?:string)=>Promise<void>;
}){
  let dialog!:HTMLDialogElement;
  const tree=createMemo(()=>props.provider?props.agents.filter(a=>a.key===props.provider):props.agents);
  /** 0: providers | models · 1: models | efforts. */
  const [stage,setStage]=createSignal<0|1>(0);
  const [provider,setProvider]=createSignal<string>();
  const [family,setFamily]=createSignal<string>();
  const [refused,setRefused]=createSignal("");
  const [refreshing,setRefreshing]=createSignal(false);
  async function runRefresh(){
    if(!props.refresh||refreshing())return;
    setRefreshing(()=>true);
    try{await props.refresh(props.provider||undefined)}
    finally{setRefreshing(()=>false)}
  }
  const modelOption=()=>optionOf(props.options(provider()??""),"model");
  const effortOption=()=>optionOf(props.options(provider()??""),"thought_level");
  /** Resolves a typed value case-insensitively against known choices, falling back to lowercase. */
  const resolveChoice=(option:ConfigOption|undefined, raw:string)=>{
    const lower=raw.toLowerCase();
    const choices=option?.choices??[];
    return choices.find(c=>c.value.toLowerCase()===lower)?.value
      ?? choices.find(c=>c.name.toLowerCase()===lower)?.value
      ?? lower;
  };
  /** A list's choices, with a value picked or typed in that it does not list yet. */
  const listed=(option:ConfigOption|undefined, extra:string|undefined):Choice[]=>{
    const choices=option?.choices??[];
    return extra&&!choices.some(c=>c.value.toLowerCase()===extra.toLowerCase())?[...choices,{value:extra,name:extra,custom:true}]:choices;
  };
  const families=createMemo(()=>listed(modelOption(),family()||(props.picked.agent===provider()?props.picked.model:undefined)));
  const efforts=createMemo(()=>listed(effortOption(),props.picked.agent===provider()&&props.picked.model===family()?props.picked.effort:undefined));
  const name=(key:string)=>props.agents.find(a=>a.key===key)?.name??key;
  const isPicked=(effort:string)=>props.picked.agent===provider()&&props.picked.model===family()&&props.picked.effort===effort;
  function openProvider(key:string){
    setProvider(()=>key);
    setFamily(()=>undefined);
    setStage(()=>0);
  }
  function openModel(model:string){
    setFamily(()=>model);
    setRefused(()=>"");
    setStage(()=>1);
  }
  /** Typing goes on in the next input line: provider → its model → that model's effort. */
  function typeNext(step:string){
    requestAnimationFrame(()=>dialog.querySelector<HTMLInputElement>(`input[data-step="${CSS.escape(step)}"]`)?.focus({preventScroll:true}));
  }
  /** The effort pane is the one place a choice applies: picking an effort closes the picker. */
  async function chooseEffort(effort:string){
    const agent=provider(), model=family();
    if(agent===undefined||model===undefined)return;
    const problem=await props.pick({agent,model,effort});
    if(problem)setRefused(()=>problem);
    else dialog.close();
  }
  /** Enter in the effort line: a typed effort applies; nothing typed runs the model at the agent's own effort. */
  async function typedEffort(effort:string){
    await chooseEffort(effort?resolveChoice(effortOption(),effort):"");
  }
  function place(){
    const rect=props.anchor().getBoundingClientRect();
    dialog.style.setProperty(css.centerX,rect.left+rect.width/2+"px");
    dialog.style.setProperty(css.centerY,rect.top+rect.height/2+"px");
  }
  function show(){
    setProvider(()=>props.provider??(props.picked.agent||tree()[0]?.key));
    setFamily(()=>props.picked.model||undefined);
    setRefused(()=>"");
    setStage(()=>props.provider?1:0);
    place();
    dialog.showModal();
  }
  onSettled(()=>{
    props.bind(show);
    const resized=()=>{if(dialog.open)place()};
    window.addEventListener("resize",resized);
    return ()=>window.removeEventListener("resize",resized);
  });
  return <dialog ref={dialog} class={css.sheet} aria-label={props.provider?"실행 중인 모델":"새 세션 모델"}
    onClick={e=>{if(e.target===dialog)dialog.close()}}>
    <header class={css.bar}>
      <nav class={css.crumbs} aria-label="선택 경로">
        <Show when={provider()} fallback={<strong>모델 선택</strong>}>{key=>
          <>
            <ProviderIcon provider={key()} name={name(key())} class={css.crumbIcon}/>
            <button class={css.crumb} disabled={stage()===0||!!props.provider} onClick={()=>setStage(()=>0)}>{name(key())}</button>
          </>}
        </Show>
        <Show when={family()}>{model=>
          <>
            <ChevronRight class={css.crumbArrow} aria-hidden="true"/>
            <button class={css.crumb} disabled={stage()===1} onClick={()=>setStage(()=>1)}>{choiceName(modelOption(),model())}</button>
          </>}
        </Show>
        <Show when={family()&&props.picked.effort&&props.picked.agent===provider()&&props.picked.model===family()}>
          <ChevronRight class={css.crumbArrow} aria-hidden="true"/>
          <span class={css.crumb}>{choiceName(effortOption(),props.picked.effort)}</span>
        </Show>
      </nav>
      <div class={css.barActions}>
        <Show when={props.refresh}>
          <button class={css.icon} type="button" aria-label="모델 목록 새로고침" data-tip="모델 목록 새로고침"
            data-busy={refreshing()?"yes":undefined} disabled={props.disabled||refreshing()}
            onClick={()=>void runRefresh()}><RotateCw aria-hidden="true"/></button>
        </Show>
        <button class={css.icon} type="button" aria-label="닫기" onClick={()=>dialog.close()}><X aria-hidden="true"/></button>
      </div>
    </header>
    <div class={css.viewport}>
      <div class={css.track} data-stage={stage()}>
        <section class={css.pane} aria-label="프로바이더" inert={stage()!==0||!!props.provider}>
          <ul class={css.list}>
            <For each={tree()} keyed={agent=>agent.key}>{agent=>
              <li class={css.item}>
                <button class={css.row} disabled={props.disabled}
                  data-focused={provider()===agent().key?"yes":undefined}
                  onClick={()=>openProvider(agent().key)}>
                  <ProviderIcon provider={agent().key} name={agent().name} class={css.providerIcon}/>
                  <span class={css.name}>{agent().name}</span>
                  <ChevronRight class={css.chevron}/>
                </button>
              </li>}
            </For>
            <AddLine label="프로바이더 입력" step="provider" disabled={props.disabled} add={async raw=>{
              const lower=raw.toLowerCase();
              const existing=tree().find(a=>a.key.toLowerCase()===lower||a.name.toLowerCase()===lower);
              const key=existing?existing.key:lower;
              if(!existing)await addProvider(key);
              openProvider(key);
              typeNext("model");
            }}/>
          </ul>
        </section>
        <section class={css.pane} aria-label="모델">
          <Show when={provider()} keyed fallback={<p class={css.note}>프로바이더를 고르세요.</p>}>{key=>
            <ul class={css.list} data-enter>
              <For each={families()} keyed={c=>c.value}>{m=>
                <li class={css.item}>
                  <button class={css.row} disabled={props.disabled} data-tip={m().description}
                    data-focused={family()===m().value?"yes":undefined}
                    onClick={()=>openModel(m().value)}>
                    <span class={css.name}>{m().name}</span>
                    <ChevronRight class={css.chevron}/>
                  </button>
                  <Show when={m().custom&&modelOption()?.choices?.some(c=>c.value===m().value)}>
                    <button class={css.icon} aria-label={m().name+" 빼기"} disabled={props.disabled}
                      onClick={()=>props.remove(key,"model",m().value)}><X/></button>
                  </Show>
                </li>}
              </For>
              <AddLine label="모델명 입력" step="model" disabled={props.disabled} add={async model=>{
                openModel(resolveChoice(modelOption(),model));
                typeNext("effort");
              }}/>
            </ul>}
          </Show>
        </section>
        <section class={css.pane} aria-label="Effort" inert={stage()!==1}>
          <Show when={stage()===1&&family()} keyed fallback={<p class={css.note}>모델을 고르세요.</p>}>{_=>
            <ul class={css.list}>
              <For each={efforts()} keyed={c=>c.value}>{e=>
                <li class={css.item}>
                  <button class={css.row} disabled={props.disabled} data-tip={e().description}
                    aria-current={isPicked(e().value)?"true":undefined} onClick={()=>void chooseEffort(e().value)}>
                    <span class={css.name}>{e().name}</span>
                  </button>
                  <Show when={e().custom&&effortOption()?.choices?.some(c=>c.value===e().value)}>
                    <button class={css.icon} aria-label={e().name+" 빼기"} disabled={props.disabled}
                      onClick={()=>props.remove(provider()!,"thought_level",e().value)}><X/></button>
                  </Show>
                </li>}
              </For>
              <AddLine label="effort 입력" step="effort" blank disabled={props.disabled}
                add={typedEffort}/>
              <Show when={refused()}><li role="alert" class={css.note}>{refused()}</li></Show>
            </ul>}
          </Show>
        </section>
      </div>
    </div>
  </dialog>;
}
