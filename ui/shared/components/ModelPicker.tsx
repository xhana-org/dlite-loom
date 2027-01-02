import Check from "@lucide/solid/icons/check";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import X from "@lucide/solid/icons/x";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, flush, For, onSettled, Show } from "solid-js";
import type { AgentInfo, Choice, ConfigOption } from "../../services/agents";
import { ProviderIcon } from "./ProviderIcon";
import { askModel, effortsOf, lastOf, modelKey, optionOf, pickedOf, readModelKeys, usable, type Picked } from "../state/agentRegistry";
import { stepFocus } from "../interactions/arrows";
import { placeSheet } from "../interactions/sheetPlace";
import { attachSheetPull, type SheetPullHandle } from "../interactions/sheetPull";
import { register } from "../interactions/shortcuts";
import { shouldReduceMotion } from "../state/settings";
import { responsive } from "../tokens/responsive";
import * as css from "./ModelPicker.css";

const NO_PROVIDER="프로바이더를 먼저 고르세요.";
/** Why a step failed: what the agent said (an `AgentProblem`). */
function reason(e:unknown){
  const said=typeof e==="object"&&e?Object.values(e).find(v=>typeof v==="string"):e;
  return typeof said==="string"&&said?said:"하지 못했습니다. 잠시 뒤 다시 해 주세요.";
}

/** A value as its choice names it. */
export function choiceName(choices:Choice[]|undefined, value:string){
  return choices?.find(c=>c.value===value)?.name??value;
}

/** A row's text; its box shows only on a row that is a checkbox. */
function Leaf(props:{name:string}){
  return <>
    <span class={css.name}>{props.name}</span>
    <span class={css.box} aria-hidden="true"><Check/></span>
  </>;
}

/** Where the picker stands: a pane to pick from, left to right. */
type Step="provider"|"model"|"effort";
/** The panes, left to right. */
const panes:Step[]=["provider","model","effort"];

/** The model for a session, as three panes side by side: providers, models, efforts. On a phone two
 * show at a time: providers and models first; a model slides them over to models and efforts. Lists are each agent's own settings; the
 * input under the panes is for models: it narrows them to those whose name or ID has what is typed, and
 * takes a model ID no row has: the provider the picker is on is asked for it as
 * typed, and it is listed once taken. Here are the providers in use; adding and installing them is in
 * settings (the agents tab). Opens
 * centred on `anchor`, and from the bottom on a phone. With `provider` (fixed by the caller: a running agent, the agent of an account picked
 * below) it is models and efforts only, and goes to a new one's models when it changes.
 * A leaf is an effort, or a model that takes none: the agent tells a model's efforts only while on it,
 * so one it has not been on is asked for as it is picked. A provider opens on the model and effort the user last used
 * with it. Arrow keys move over the rows and the panes. `marks` points out leaves by key; with `toggle` the leaves are checkboxes over `marks` instead, and nothing closes.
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
  /** Leaves to point out, by model key. */
  marks?:readonly string[];
  /** Checks or unchecks a leaf by its key in place of picking it. */
  toggle?:(key:string)=>void;
  /** What goes under the panes; `close` closes the picker. */
  footer?:(close:()=>void)=>JSX.Element;
}){
  let dialog!:HTMLDialogElement;
  let track!:HTMLDivElement;
  let input!:HTMLInputElement;
  let pullHandle: SheetPullHandle | undefined;
  /** Takes the arrow keys back, while open. */
  let release:(()=>void)|undefined;
  const [step,setStep]=createSignal<Step>("model");
  const media=window.matchMedia(responsive.compact);
  const [compact,setCompact]=createSignal(media.matches);
  /** The panes in view: all three, providers | models, or models | efforts. */
  const stage=()=>props.provider?"efforts":!compact()?"all":step()==="effort"?"efforts":"models";
  const effortsIn=()=>stage()==="efforts"||stage()==="all";
  const [provider,setProvider]=createSignal<string>();
  /** What waits on an agent's answer: the model asked for, and of whom. */
  const [asking,setAsking]=createSignal<{agent:string; id:string}>();
  const disabled=()=>props.disabled||!!asking();
  const [family,setFamily]=createSignal<string>();
  const [typed,setTyped]=createSignal("");
  const [problem,setProblem]=createSignal("");
  const modelOption=()=>optionOf(props.options(provider()??""),"model");
  const excluded=(id:string)=>modelOption()?.excluded?.includes(id);
  const effortsOn=(model:string)=>effortsOf(props.options(provider()??""),model);
  /** The marked leaves as their parts. */
  const read=readModelKeys(()=>[...props.marks??[]]);
  const marked=createMemo(()=>(props.marks??[]).flatMap(key=>pickedOf(read().get(key))??[]));
  /** The providers here: those to offer, or the fixed one. */
  const tree=createMemo(()=>props.agents.filter(a=>props.provider?a.key===props.provider:usable(a)));
  const installed=(key:string)=>props.agents.find(a=>a.key===key)?.installed!==false;
  /** The provider's models, and those picked or marked though it does not list them. */
  const families=createMemo(():Choice[]=>{
    const all=modelOption()?.choices??[];
    const used=[family()||(props.picked.agent===provider()?props.picked.model:undefined),...marked().filter(p=>p.agent===provider()).map(p=>p.model)];
    const choices=[...all];
    for(const model of used)
      if(model&&!excluded(model)&&!choices.some(c=>c.value.toLowerCase()===model.toLowerCase()))choices.push({value:model,name:model,custom:true});
    return choices;
  });
  /** A model is a leaf itself when it takes no effort. */
  const modelIsLeaf=(model:string)=>effortsOn(model)?.length===0;
  const leaf=(model:string, effort="")=>modelKey({agent:provider()??"",model,effort});
  const isMarked=(key:string)=>!!props.marks?.includes(key);
  /** The leaf a row stands for: an effort, or a model that takes none. */
  const leafOf=(model:string, effort?:string)=>effort!==undefined||modelIsLeaf(model)?leaf(model,effort??""):undefined;
  /** A row's state, in one place: with `toggle` a leaf is a checkbox over `marks`; otherwise the row
   * is lit where the picker stands. */
  const rowState=(key:string|undefined, here:boolean)=>props.toggle
    ?(key===undefined?{}:{role:"checkbox" as const,"aria-checked":isMarked(key)?"true" as const:"false" as const})
    :{"aria-current":here?"true" as const:undefined};
  /** A model row is marked when it, or one of its efforts, is. */
  const modelMarked=(model:string)=>marked().some(p=>p.agent===provider()&&p.model===model);
  const name=(key:string)=>props.agents.find(a=>a.key===key)?.name??key;
  /** What a provider stands at: the pick when it is the provider's, else what the user last used with it. Checking leaves stands nowhere. */
  const standing=(agent:string|undefined):Picked|undefined=>props.toggle||!agent?undefined
    :props.picked.agent===agent&&props.picked.model?props.picked:lastOf(agent);
  const isPicked=(effort:string)=>{const at=standing(provider());return !!at&&at.model===family()&&at.effort===effort};
  /** On to `next`, with nothing typed for it yet. */
  function go(next:Step){
    setStep(()=>next);
    setTyped(()=>"");
    setProblem(()=>"");
    land();
  }
  function openProvider(key:string){
    setProvider(()=>key);
    setFamily(()=>standing(key)?.model);
    go("model");
  }
  /** A model taken, from its row or as typed: its efforts are asked for first when not known yet. */
  async function choose(model:string){
    const on=effortsOn(model)?model:await ask(model);
    if(on!==undefined)await press(on);
  }
  /** A leaf is the one place a choice applies: picking it closes the picker, or with
   * `toggle` checks or unchecks it. Any other model opens its efforts. */
  async function press(model:string, effort?:string){
    const agent=provider();
    if(agent===undefined)return;
    setFamily(()=>model);
    const key=leafOf(model,effort);
    if(!key)return go("effort");
    if(props.toggle){props.toggle(key);return}
    setProblem(()=>"");
    const refusal=await props.pick?.({agent,model,effort:effort??""});
    if(refusal)setProblem(()=>refusal);
    else dialog.close();
  }
  /** Asks the provider the picker is on for a model, exactly as given: the one it takes, its efforts
   * known by then. Undefined when the picker was closed meanwhile. */
  async function ask(id:string){
    const opened=opening, agent=provider()!;
    setAsking(()=>({agent,id}));
    try{
      const on=await askModel(agent,id);
      if(opened!==opening||!dialog.open)return;
      flush();
      return on;
    }finally{setAsking(()=>undefined);land()}
  }
  /** The models what is typed leaves. */
  const left=createMemo(()=>{
    const text=typed().trim().toLowerCase();
    return families().filter(m=>m.value.toLowerCase().includes(text)||m.name.toLowerCase().includes(text));
  });
  /** The model typed in full, by its ID or its name in any case. */
  const rowOf=(text:string)=>{
    const lower=text.toLowerCase();
    return left().find(m=>m.value.toLowerCase()===lower)??left().find(m=>m.name.toLowerCase()===lower);
  };
  const label="모델 이름이나 ID 입력 (예: claude-opus-5-6)";
  /** What typed text no model has can become, each as a row over the input; Enter takes the first. */
  const offers=():{label:string; take:()=>unknown}[]=>{
    const text=typed().trim();
    const asked=asking();
    if(asked)return [{label:`${name(asked.agent)}에 ${asked.id} 사용가능한 effort 확인 중`,take:()=>{}}];
    if(!text||rowOf(text)||excluded(text))return [];
    const agent=provider();
    return agent&&installed(agent)?[{label:`${name(agent)}에서 ${text} 쓰기`,take:()=>choose(text)}]:[];
  };
  /** Does one thing the user asked for here, and says why when it fails. */
  async function run(act:()=>unknown){
    setProblem(()=>"");
    try{await act()}catch(e){setProblem(()=>reason(e))}
  }
  /** Takes what is typed: the model it names, else the first thing it can become. */
  function commit(){
    const text=typed().trim();
    if(asking()||!text)return;
    const row=rowOf(text);
    if(row){void run(()=>choose(row.value));return}
    const offer=offers()[0];
    if(offer)void run(offer.take);
    else setProblem(()=>NO_PROVIDER);
  }
  const picked="[data-focused],[data-at]";
  /** The pane of a step. */
  const paneOf=(step:Step)=>track.children[Math.max(0,panes.indexOf(step))]!;
  /** Puts the focus on what a pane has picked, else on its first row; with no rows, in the pane before. */
  function enter(pane:Element|null){
    if(!pane)return;
    const row=pane.querySelector<HTMLElement>(picked)??pane.querySelector<HTMLElement>("li button:enabled");
    if(row)row.focus();
    else enter(pane.previousElementSibling);
  }
  /** Puts the focus where the step is (or `to`), once drawn, unless it is there or in the input. */
  function land(to?:Step){
    requestAnimationFrame(()=>{
      const pane=paneOf(to??step()), at=document.activeElement;
      if(dialog.open&&at!==input&&!pane.contains(at))enter(pane);
    });
  }
  /** Where the focus is: its pane, its row, and the row's controls. */
  const focused=()=>{
    const row=document.activeElement?.closest("li"), pane=row?.closest("section");
    return pane&&track.contains(pane)?{pane,row,controls:[...row!.querySelectorAll<HTMLElement>("button:enabled")]}:undefined;
  };
  /** Up and down: the same control of the next row, the input under the last one (over it, with a model typed, the models). */
  function along(by:number){
    const at=document.activeElement, pane=focused()?.pane??(at===input?paneOf(typed()?"model":step()):undefined);
    if(!pane)return land();
    const rows=[...pane.querySelectorAll("li")].flatMap(row=>{
      const controls=[...row.querySelectorAll<HTMLElement>("button:enabled")];
      return controls.find(c=>c===at)??controls.find(c=>c.className===at?.className)??controls[0]??[];
    });
    stepFocus([...rows,input],by);
  }
  /** Left and right: along the row's controls, then to the pane beside. On the way right a row that
   * its pane has not picked is picked, unless that is the choice itself. */
  function across(by:number){
    const here=focused();
    if(!here)return land();
    const at=document.activeElement as HTMLElement, next=here.controls[here.controls.indexOf(at)+by];
    if(next)return next.focus();
    const to=panes[[...track.children].indexOf(here.pane)+by];
    if(!to||to==="provider"&&props.provider)return;
    if(at.dataset.leaf!==undefined&&by>0)return;
    const open=by>0&&!here.row!.querySelector(picked);
    if(open)here.controls[0]!.click();
    else go(to);
  }
  function place(){
    if(!compact())placeSheet(dialog,props.anchor());
  }
  /** Counts the times the picker opened: an answer that comes for an earlier one is let go. */
  let opening=0;
  function show(){
    opening++;
    const provider=props.provider??(props.picked.agent||props.agents.find(usable)?.key);
    setProvider(()=>provider);
    setFamily(()=>standing(provider)?.model);
    go(provider?"model":"provider");
    pullHandle?.reset();
    dialog.showModal();
    place();
    release??=register({ArrowUp:()=>along(-1),ArrowDown:()=>along(1),ArrowLeft:()=>across(-1),ArrowRight:()=>across(1)});
  }
  function dismiss(){
    if(pullHandle)pullHandle.dismiss();
    else dialog.close();
  }
  // A fixed provider changed while open: on to its models.
  createEffect(()=>props.provider,key=>{
    if(!key||!dialog?.open)return;
    openProvider(key);
  });
  onSettled(()=>{
    props.bind(show);
    pullHandle = attachSheetPull(dialog, {
      enabled: compact,
      onDismiss: () => { dialog.close(); pullHandle?.reset(); },
      reducedMotion: shouldReduceMotion,
    });
    const resized=()=>{if(dialog.open)place()};
    const narrowed=()=>setCompact(()=>media.matches);
    window.addEventListener("resize",resized);
    media.addEventListener("change",narrowed);
    return ()=>{pullHandle?.stop();pullHandle=undefined;window.removeEventListener("resize",resized);media.removeEventListener("change",narrowed);release?.()};
  });
  return <dialog ref={dialog} class={css.sheet} data-panes={props.provider?"2":"3"} aria-label={props.title??(props.provider?"실행 중인 모델":"새 세션 모델")}
    onCancel={e=>{if(compact()){e.preventDefault();dismiss()}}}
    onClose={()=>{pullHandle?.reset();release?.();release=undefined}}
    onKeyDown={e=>{
      // A letter typed on a row goes to the input.
      if((e.target===dialog||e.target instanceof HTMLButtonElement)&&e.key.length===1&&e.key!==" "&&!e.ctrlKey&&!e.metaKey&&!e.altKey)input.focus();
    }}
    onClick={e=>{if(e.target===dialog)dismiss()}}>
    <div class={css.grabber} aria-hidden="true"/>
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
            <button class={css.crumb} disabled={step()==="model"} onClick={()=>go("model")}>{choiceName(modelOption()?.choices,model())}</button>
          </>}
        </Show>
        <Show when={standing(provider())?.model===family()&&standing(provider())?.effort}>{effort=>
          <>
            <ChevronRight class={css.crumbArrow} aria-hidden="true"/>
            <span class={css.crumb}>{choiceName(effortsOn(family()!),effort())}</span>
          </>}
        </Show>
      </nav>
      <div class={css.barActions}>
        <button class={`${css.icon} ${css.closeButton}`} type="button" aria-label="닫기" onClick={dismiss}><X aria-hidden="true"/></button>
      </div>
    </header>
    <div class={css.viewport}>
      <div ref={track} class={css.track} data-stage={stage()}>
        <section class={css.pane} aria-label="프로바이더" inert={stage()==="efforts"}>
          <Show when={tree().length} fallback={<p class={css.note}>사용 중인 프로바이더가 없어요. 설정 → 에이전트에서 연결해 주세요.</p>}>
          <ul class={css.list}>
            <For each={tree()} keyed={agent=>agent.key}>{agent=>
              <li class={css.item}>
                <button class={css.row} disabled={disabled()}
                  data-focused={provider()===agent().key?"yes":undefined}
                  onClick={()=>openProvider(agent().key)}>
                  <ProviderIcon provider={agent().key} name={agent().name} class={css.providerIcon}/>
                  <span class={css.name}>{agent().name}</span>
                  <ChevronRight class={css.chevron}/>
                </button>
              </li>}
            </For>
          </ul>
          </Show>
        </section>
        <section class={css.pane} aria-label="모델">
          <Show when={provider()} fallback={<p class={css.note}>프로바이더를 고르세요.</p>}>{key=>
            <Show when={installed(key())} fallback={<p class={css.note}>설치되어 있지 않아요. 설정 → 에이전트에서 설치해 주세요.</p>}>
            <ul class={css.list} data-enter>
              <For each={left()} keyed={c=>c.value}>{m=>
                <li class={css.item}>
                  <button class={css.row} disabled={disabled()} data-tip={m().description}
                    {...rowState(leafOf(m().value),family()===m().value)} data-at={family()===m().value?"":undefined}
                    data-leaf={modelIsLeaf(m().value)?"":undefined}
                    data-marked={modelMarked(m().value)?"yes":undefined}
                    onClick={()=>void run(()=>choose(m().value))}>
                    <Leaf name={m().name}/>
                  </button>
                </li>}
              </For>
            </ul>
            </Show>}
          </Show>
        </section>
        <section class={css.pane} aria-label="Effort" inert={!effortsIn()}>
          <Show when={effortsIn()&&family()} keyed fallback={<p class={css.note}>모델을 고르세요.</p>}>{_=>
            <ul class={css.list}>
              <For each={effortsOn(family()!)??[]} keyed={c=>c.value}>{e=>
                <li class={css.item}>
                  <button class={css.row} disabled={disabled()} data-tip={e().description}
                    {...rowState(leaf(family()!,e().value),isPicked(e().value))} data-at={isPicked(e().value)?"":undefined}
                    data-marked={isMarked(leaf(family()!,e().value))?"yes":undefined}
                    onClick={()=>void run(()=>press(family()!,e().value))}>
                    <Leaf name={e().name}/>
                  </button>
                </li>}
              </For>
            </ul>}
          </Show>
        </section>
      </div>
    </div>
    <div class={css.entry}>
      <Show when={problem()}><span role="alert">{problem()}</span></Show>
      <For each={offers()} keyed={o=>o.label}>{offer=><button class={css.row} type="button" disabled={disabled()} onClick={()=>void run(offer().take)}>
        <span class={css.name}>{offer().label}</span></button>}</For>
      <input ref={input} aria-label={label} placeholder={label} disabled={props.disabled} readonly={!!asking()} value={typed()}
        autocapitalize="none" autocomplete="off"
        onInput={e=>{const text=e.currentTarget.value;setTyped(()=>text);setProblem(()=>"")}}
        onKeyDown={e=>{
          if(e.isComposing)return;
          if(e.key==="ArrowUp"){e.preventDefault();along(-1)}
          if(e.key==="Enter"){e.preventDefault();e.stopPropagation();commit()}
          if(e.key==="Escape"&&typed()){e.preventDefault();e.stopPropagation();setTyped(()=>"");setProblem(()=>"")}
        }}/>
    </div>
    <Show when={props.footer}>{footer=><footer class={css.foot}>{footer()(()=>dialog.close())}</footer>}</Show>
  </dialog>;
}
