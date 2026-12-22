import Check from "@lucide/solid/icons/check";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import RotateCw from "@lucide/solid/icons/rotate-cw";
import X from "@lucide/solid/icons/x";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { AgentInfo, Choice, ConfigOption } from "../../services/agents";
import { ProviderIcon } from "./ProviderIcon";
import { addProvider, modelKey, optionOf, pickedOf, plainWord, readModelKeys, type Picked } from "../state/agentRegistry";
import * as css from "./ModelPicker.css";

const problems:Record<string,string>={
  word:"공백 없이 영문, 숫자, . _ - : / [ ] 로 128자 이내 (첫 글자 - 불가)",
  choice:"이 이름은 쓸 수 없습니다.",
  busy:"목록이 가득 찼습니다.",
};

/** A value as its option names it. */
export function choiceName(option:ConfigOption|undefined, value:string){
  return option?.choices?.find(c=>c.value===value)?.name??value;
}

/** A row's name, with its memo when it is marked and a checkbox in check mode. */
/** A row's text; its box shows only on a row that is a checkbox. */
function Leaf(props:{name:string; memo:string|undefined}){
  return <>
    <span class={css.name}>{props.name}</span>
    <Show when={props.memo}><span class={css.memo}>{props.memo}</span></Show>
    <span class={css.box} aria-hidden="true"><Check/></span>
  </>;
}

/** What the input line takes: a name for one pane, left to right. */
type Step="provider"|"model"|"effort";
const inputLabel:Record<Step,string>={provider:"프로바이더 입력",model:"모델 입력 (목록에 없으면 전체 ID)",effort:"effort 입력"};

/** The model for a session, as three panes that slide two at a time: providers and models
 * first; a model slides them over to models and efforts. Lists are each agent's own settings; one
 * input under the panes takes the step at hand, a name none of them lists as it is typed. Opens
 * centred on `anchor`, and from the bottom on a phone. With `provider` (fixed by the caller: a running agent, the agent of an account picked
 * below) it opens on models and efforts only, and goes to a new one's models when it changes.
 * A leaf is an effort, or a model of an agent that has no effort. `marks` points out leaves by key,
 * each with its memo; with `toggle` the leaves are checkboxes over `marks` instead, and nothing closes.
 * `footer` fills the space under the panes, for what a caller adds to a pick (an account), given
 * a way to close the picker. */
export function ModelPicker(props:{
  agents:AgentInfo[]; options:(agent:string)=>ConfigOption[]; picked:Picked; disabled:boolean; anchor:()=>HTMLElement;
  provider?:string;
  /** What the picker is for, when it is not a session's model. */
  title?:string;
  bind:(open:()=>void)=>void;
  /** Applies a pick; resolves to the agent's refusal, or null. */
  pick?:(picked:Picked)=>Promise<string|null>;
  /** Leaves to point out, by model key, with each one's memo ("" for none). */
  marks?:ReadonlyMap<string,string>;
  /** Checks or unchecks a leaf by its key in place of picking it. */
  toggle?:(key:string)=>void;
  remove:(agent:string, category:string, value:string)=>void;
  /** Re-probes ACP adapters for model/effort options (manual reset button). */
  refresh?:(agent?:string)=>Promise<void>;
  /** What goes under the panes; `close` closes the picker. */
  footer?:(close:()=>void)=>JSX.Element;
}){
  let dialog!:HTMLDialogElement;
  const tree=createMemo(()=>props.provider?props.agents.filter(a=>a.key===props.provider):props.agents);
  const [step,setStep]=createSignal<Step>("model");
  /** 0: providers | models · 1: models | efforts. */
  const stage=()=>props.provider||step()==="effort"?1:0;
  const [provider,setProvider]=createSignal<string>();
  const [family,setFamily]=createSignal<string>();
  const [typed,setTyped]=createSignal("");
  const [problem,setProblem]=createSignal("");
  const [refreshing,setRefreshing]=createSignal(false);
  async function runRefresh(){
    if(!props.refresh||refreshing())return;
    setRefreshing(()=>true);
    try{await props.refresh(props.provider||undefined)}
    finally{setRefreshing(()=>false)}
  }
  const modelOption=()=>optionOf(props.options(provider()??""),"model");
  const effortOption=()=>optionOf(props.options(provider()??""),"thought_level");
  /** A list's choices, with values picked, marked or typed in that it does not list yet. */
  const listed=(option:ConfigOption|undefined, extras:(string|undefined)[]):Choice[]=>{
    const choices=[...option?.choices??[]];
    for(const extra of extras)
      if(extra&&!choices.some(c=>c.value.toLowerCase()===extra.toLowerCase()))choices.push({value:extra,name:extra,custom:true});
    return choices;
  };
  /** The marked leaves as their parts. */
  const read=readModelKeys(()=>[...props.marks?.keys()??[]]);
  const marked=createMemo(()=>[...props.marks?.keys()??[]].flatMap(key=>pickedOf(read().get(key))??[]));
  const families=createMemo(()=>listed(modelOption(),[family()||(props.picked.agent===provider()?props.picked.model:undefined),
    ...marked().filter(p=>p.agent===provider()).map(p=>p.model)]));
  const efforts=createMemo(()=>listed(effortOption(),[props.picked.agent===provider()&&props.picked.model===family()?props.picked.effort:undefined,
    ...marked().filter(p=>p.agent===provider()&&p.model===family()).map(p=>p.effort)]));
  /** A model is a leaf itself when its agent has no effort. */
  const modelIsLeaf=()=>!effortOption();
  const leaf=(model:string, effort="")=>modelKey({agent:provider()??"",model,effort});
  const memo=(key:string)=>props.marks?.get(key);
  /** The leaf a row stands for: an effort, or a model of an agent that has no effort. */
  const leafOf=(model:string, effort?:string)=>effort!==undefined||modelIsLeaf()?leaf(model,effort??""):undefined;
  /** A row's state, in one place: with `toggle` a leaf is a checkbox over `marks`; otherwise the row
   * is lit where the picker stands. */
  const rowState=(key:string|undefined, here:boolean)=>props.toggle
    ?(key===undefined?{}:{role:"checkbox" as const,"aria-checked":memo(key)===undefined?"false" as const:"true" as const})
    :{"aria-current":here?"true" as const:undefined};
  /** A model row is marked when it, or one of its efforts, is. */
  const modelMarked=(model:string)=>marked().some(p=>p.agent===provider()&&p.model===model);
  const name=(key:string)=>props.agents.find(a=>a.key===key)?.name??key;
  const isPicked=(effort:string)=>props.picked.agent===provider()&&props.picked.model===family()&&props.picked.effort===effort;
  /** On to `next`, with nothing typed for it yet. */
  function go(next:Step){
    setStep(()=>next);
    setTyped(()=>"");
    setProblem(()=>"");
  }
  function openProvider(key:string){
    setProvider(()=>key);
    setFamily(()=>undefined);
    go("model");
  }
  /** A row pressed. With `toggle` a leaf is checked or unchecked and nothing closes; otherwise a
   * model opens its efforts, and an effort is the one place a choice applies: picking it closes the picker. */
  async function press(model:string, effort?:string){
    const agent=provider();
    if(agent===undefined)return;
    setFamily(()=>model);
    const key=leafOf(model,effort);
    if(props.toggle&&key){props.toggle(key);return}
    if(effort===undefined){go("effort");return}
    setProblem(()=>"");
    const refusal=await props.pick?.({agent,model,effort});
    if(refusal)setProblem(()=>refusal);
    else dialog.close();
  }
  /** Each step's rows, and what taking one of them, or a name that is none of them, does. */
  const steps:Record<Step,{rows:()=>{value:string; name:string}[]; take:(value:string)=>Promise<void>}>={
    provider:{rows:()=>tree().map(a=>({value:a.key,name:a.name})),take:async key=>{
      if(!tree().some(a=>a.key===key))await addProvider(key);
      openProvider(key);
    }},
    model:{rows:families,take:model=>press(model)},
    effort:{rows:efforts,take:async effort=>{
      const model=family();
      if(model!==undefined)await press(model,effort);
    }},
  };
  /** The row a typed name stands for, by its value or its name in any case. */
  const rowOf=(text:string)=>{
    const lower=text.toLowerCase(), rows=steps[step()].rows();
    return rows.find(r=>r.value.toLowerCase()===lower)??rows.find(r=>r.name.toLowerCase()===lower);
  };
  /** What Enter does when no row says it: a name taken as it is typed, or a model run at the agent's own effort. */
  const offer=()=>{
    const text=typed().trim();
    if(text)return rowOf(text)||!plainWord(text)?undefined:text+" 그대로 쓰기";
    return step()==="effort"&&family()?"effort 없이 쓰기":undefined;
  };
  /** Takes what is typed: the row it names, else the text itself. */
  async function commit(){
    const text=typed().trim();
    if(!text&&step()!=="effort")return;
    const row=text?rowOf(text):undefined;
    if(text&&!row&&!plainWord(text)){setProblem(()=>problems.word!);return}
    setProblem(()=>"");
    try{
      await steps[step()].take(row?.value??text);
      setTyped(()=>"");
    }catch(e){setProblem(()=>problems[String(e)]??(typeof e==="string"&&e?e:"추가하지 못했습니다."))}
  }
  function place(){
    const rect=props.anchor().getBoundingClientRect();
    dialog.style.setProperty(css.centerX,rect.left+rect.width/2+"px");
    dialog.style.setProperty(css.centerY,rect.top+rect.height/2+"px");
  }
  function show(){
    const provider=props.provider??(props.picked.agent||tree()[0]?.key);
    setProvider(()=>provider);
    setFamily(()=>props.picked.model||undefined);
    go(provider?"model":"provider");
    place();
    dialog.showModal();
  }
  // A fixed provider changed while open: on to its models.
  createEffect(()=>props.provider,key=>{
    if(!key||!dialog?.open)return;
    openProvider(key);
  });
  onSettled(()=>{
    props.bind(show);
    const resized=()=>{if(dialog.open)place()};
    window.addEventListener("resize",resized);
    return ()=>window.removeEventListener("resize",resized);
  });
  return <dialog ref={dialog} class={css.sheet} aria-label={props.title??(props.provider?"실행 중인 모델":"새 세션 모델")}
    onClick={e=>{if(e.target===dialog)dialog.close()}}>
    <header class={css.bar}>
      <nav class={css.crumbs} aria-label="선택 경로">
        <Show when={provider()} fallback={<strong>모델 선택</strong>}>{key=>
          <>
            <ProviderIcon provider={key()} name={name(key())} class={css.crumbIcon}/>
            <button class={css.crumb} disabled={step()==="provider"||!!props.provider} onClick={()=>go("provider")}>{name(key())}</button>
          </>}
        </Show>
        <Show when={family()}>{model=>
          <>
            <ChevronRight class={css.crumbArrow} aria-hidden="true"/>
            <button class={css.crumb} disabled={step()==="model"} onClick={()=>go("model")}>{choiceName(modelOption(),model())}</button>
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
          </ul>
        </section>
        <section class={css.pane} aria-label="모델">
          <Show when={provider()} keyed fallback={<p class={css.note}>프로바이더를 고르세요.</p>}>{key=>
            <ul class={css.list} data-enter>
              <For each={families()} keyed={c=>c.value}>{m=>
                <li class={css.item}>
                  <button class={css.row} disabled={props.disabled} data-tip={m().description}
                    {...rowState(leafOf(m().value),family()===m().value)}
                    data-marked={modelMarked(m().value)?"yes":undefined}
                    onClick={()=>void press(m().value)}>
                    <Leaf name={m().name} memo={modelIsLeaf()?memo(leaf(m().value)):undefined}/>
                  </button>
                  <Show when={m().custom&&modelOption()?.choices?.some(c=>c.value===m().value)}>
                    <button class={css.icon} aria-label={m().name+" 빼기"} disabled={props.disabled}
                      onClick={()=>props.remove(key,"model",m().value)}><X/></button>
                  </Show>
                </li>}
              </For>
            </ul>}
          </Show>
        </section>
        <section class={css.pane} aria-label="Effort" inert={stage()!==1}>
          <Show when={stage()===1&&family()} keyed fallback={<p class={css.note}>모델을 고르세요.</p>}>{_=>
            <ul class={css.list}>
              <For each={efforts()} keyed={c=>c.value}>{e=>
                <li class={css.item}>
                  <button class={css.row} disabled={props.disabled} data-tip={e().description}
                    {...rowState(leaf(family()!,e().value),isPicked(e().value))}
                    data-marked={memo(leaf(family()!,e().value))!==undefined?"yes":undefined}
                    onClick={()=>void press(family()!,e().value)}>
                    <Leaf name={e().name} memo={memo(leaf(family()!,e().value))}/>
                  </button>
                  <Show when={e().custom&&effortOption()?.choices?.some(c=>c.value===e().value)}>
                    <button class={css.icon} aria-label={e().name+" 빼기"} disabled={props.disabled}
                      onClick={()=>props.remove(provider()!,"thought_level",e().value)}><X/></button>
                  </Show>
                </li>}
              </For>
            </ul>}
          </Show>
        </section>
      </div>
    </div>
    <div class={css.entry}>
      <Show when={problem()}><span role="alert">{problem()}</span></Show>
      <Show when={offer()}>{label=><button class={css.row} type="button" disabled={props.disabled} onClick={()=>void commit()}>
        <span class={css.name}>{label()}</span></button>}</Show>
      <input aria-label={inputLabel[step()]} placeholder={inputLabel[step()]} disabled={props.disabled} value={typed()}
        spellcheck={false} autocapitalize="none" autocomplete="off"
        onInput={e=>{const text=e.currentTarget.value;setTyped(()=>text);setProblem(()=>"")}}
        onKeyDown={e=>{
          if(e.isComposing)return;
          if(e.key==="Enter"){e.preventDefault();e.stopPropagation();void commit()}
          if(e.key==="Escape"&&typed()){e.preventDefault();e.stopPropagation();setTyped(()=>"");setProblem(()=>"")}
        }}/>
    </div>
    <Show when={props.footer}>{footer=><footer class={css.foot}>{footer()(()=>dialog.close())}</footer>}</Show>
  </dialog>;
}
