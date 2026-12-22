import Check from "@lucide/solid/icons/check";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import RotateCw from "@lucide/solid/icons/rotate-cw";
import Settings from "@lucide/solid/icons/settings";
import X from "@lucide/solid/icons/x";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, flush, For, onSettled, Show } from "solid-js";
import type { AgentInfo, Choice, ConfigOption } from "../../services/agents";
import { can } from "../../services/host";
import { ProviderIcon } from "./ProviderIcon";
import { addProvider, agentShown, askModel, effortsOf, forget, installAgent, installOf, modelKey, modelShown, optionOf, pickedOf, readModelKeys, removeProvider, show as showKey, type Picked } from "../state/agentRegistry";
import { stepFocus } from "../interactions/arrows";
import { register } from "../interactions/shortcuts";
import { responsive } from "../tokens/responsive";
import * as css from "./ModelPicker.css";

const problems:Record<string,string>={
  command:"프로바이더를 띄우는 명령을 입력하세요.",
  choice:"앱에 이미 있는 프로바이더입니다. 위에서 켜 주세요.",
  provider:"프로바이더를 고르세요.",
  effort:"목록에 있는 effort를 고르세요.",
  missing:"이 프로바이더는 설치되어 있지 않습니다.",
  terminal:"설치할 터미널 탭을 열지 못했습니다. 워크스페이스를 하나 연 뒤 다시 해 주세요.",
  install:"설치 명령은 끝났지만 프로그램을 찾지 못했습니다. 터미널 탭에서 결과를 보고, 설치됐으면 앱을 다시 켜 주세요.",
};
/** Why a step failed: a code of ours, or what the agent said (an `AgentProblem`). */
function reason(e:unknown){
  const said=typeof e==="object"&&e?Object.values(e).find(v=>typeof v==="string"):e;
  return problems[String(said)]??(typeof said==="string"&&said?said:"하지 못했습니다. 잠시 뒤 다시 해 주세요.");
}

/** A value as its choice names it. */
export function choiceName(choices:Choice[]|undefined, value:string){
  return choices?.find(c=>c.value===value)?.name??value;
}

/** A row's text; its box shows only on a row that is a checkbox. */
function Leaf(props:{name:string; memo:string|undefined}){
  return <>
    <span class={css.name}>{props.name}</span>
    <Show when={props.memo}><span class={css.memo}>{props.memo}</span></Show>
    <span class={css.box} aria-hidden="true"><Check/></span>
  </>;
}

/** A row's switch in settings mode: whether the picker shows it. */
function Shown(props:{name:string; on:boolean; disabled:boolean; set:(on:boolean)=>void}){
  return <button class={css.toggle} type="button" role="switch" aria-checked={props.on?"true":"false"} aria-label={props.name+" 보이기"}
    disabled={props.disabled} onClick={()=>props.set(!props.on)}><span aria-hidden="true"/></button>;
}

/** What the input line takes: a name for one pane, left to right, or what to add in settings mode. */
type Step="provider"|"model"|"effort"|"settings";
/** The panes, left to right. */
const panes:Step[]=["provider","model","effort"];
const inputLabel:Record<Step,string>={provider:"프로바이더 이름이나 모델 ID 입력",model:"모델 이름이나 ID 입력 (예: claude-opus-5-6)",effort:"effort 입력",settings:"추가할 모델 ID 입력"};

/** The model for a session, as three panes side by side: providers, models, efforts. On a phone two
 * show at a time: providers and models first; a model slides them over to models and efforts. Lists are each agent's own settings; one
 * input under the panes narrows the pane it is on to the rows whose name or ID has what is typed, and
 * takes a row's name, or a model ID no row has: the agent it goes to is asked for it as typed, and it
 * is listed once taken. The gear turns the panes into settings: every
 * provider and model with a switch for whether the picker shows it, and what the user added can go. A
 * provider not installed is installed from its row. Opens
 * centred on `anchor`, and from the bottom on a phone. With `provider` (fixed by the caller: a running agent, the agent of an account picked
 * below) it is models and efforts only, and goes to a new one's models when it changes.
 * A leaf is an effort, or a model that takes none: the agent tells a model's efforts only while on it,
 * so one it has not been on is asked for as it is picked. Arrow keys move over the rows and the panes. `marks` points out leaves by key,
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
  /** Re-probes ACP adapters for model/effort options (settings mode's button, and a provider turned on). */
  refresh?:(agent?:string)=>Promise<void>;
  /** What goes under the panes; `close` closes the picker. */
  footer?:(close:()=>void)=>JSX.Element;
}){
  let dialog!:HTMLDialogElement;
  let track!:HTMLDivElement;
  let input!:HTMLInputElement;
  /** Takes the arrow keys back, while open. */
  let release:(()=>void)|undefined;
  const [step,setStep]=createSignal<Step>("model");
  const settings=()=>step()==="settings";
  const media=window.matchMedia(responsive.compact);
  const [compact,setCompact]=createSignal(media.matches);
  /** The panes in view: all three, providers | models, models | efforts, or providers | models as settings. */
  const stage=()=>settings()?"settings":props.provider?"efforts":!compact()?"all":step()==="effort"?"efforts":"models";
  const effortsIn=()=>stage()==="efforts"||stage()==="all";
  const [provider,setProvider]=createSignal<string>();
  /** The provider was picked by hand since the picker opened: a model typed in goes to it. */
  const [chosen,setChosen]=createSignal(false);
  /** What waits on an agent's answer: the model asked for, and of whom. */
  const [asking,setAsking]=createSignal<{agent:string; id:string}>();
  const disabled=()=>props.disabled||!!asking();
  const [family,setFamily]=createSignal<string>();
  const [typed,setTyped]=createSignal("");
  const [problem,setProblem]=createSignal("");
  const [refreshing,setRefreshing]=createSignal(false);
  async function runRefresh(agent=props.provider){
    if(!props.refresh||refreshing())return;
    setRefreshing(()=>true);
    try{await props.refresh(agent||undefined)}
    finally{setRefreshing(()=>false)}
  }
  const modelOption=()=>optionOf(props.options(provider()??""),"model");
  const effortsOn=(model:string)=>effortsOf(props.options(provider()??""),model);
  /** A list's choices, with values picked, marked or typed in that it does not list yet. */
  const listed=(all:Choice[]|undefined, extras:(string|undefined)[], keep:(c:Choice)=>boolean=()=>true):Choice[]=>{
    const choices=(all??[]).filter(c=>keep(c)||extras.includes(c.value));
    for(const extra of extras)
      if(extra&&!choices.some(c=>c.value.toLowerCase()===extra.toLowerCase()))choices.push({value:extra,name:extra,custom:true});
    return choices;
  };
  /** The marked leaves as their parts. */
  const read=readModelKeys(()=>[...props.marks?.keys()??[]]);
  const marked=createMemo(()=>[...props.marks?.keys()??[]].flatMap(key=>pickedOf(read().get(key))??[]));
  /** The providers here: all of them in settings mode, else those shown and those in use. */
  const tree=createMemo(()=>props.agents.filter(a=>props.provider?a.key===props.provider
    :settings()||agentShown(a)||[props.picked.agent,...marked().map(p=>p.agent)].includes(a.key)));
  const families=createMemo(()=>settings()?modelOption()?.choices??[]
    :listed(modelOption()?.choices,[family()||(props.picked.agent===provider()?props.picked.model:undefined),
      ...marked().filter(p=>p.agent===provider()).map(p=>p.model)],c=>modelShown(provider()??"",c.value)));
  const efforts=createMemo(()=>listed(effortsOn(family()??""),[props.picked.agent===provider()&&props.picked.model===family()?props.picked.effort:undefined,
    ...marked().filter(p=>p.agent===provider()&&p.model===family()).map(p=>p.effort)]));
  /** A model is a leaf itself when it takes no effort. */
  const modelIsLeaf=(model:string)=>effortsOn(model)?.length===0;
  const leaf=(model:string, effort="")=>modelKey({agent:provider()??"",model,effort});
  const memo=(key:string)=>props.marks?.get(key);
  /** The leaf a row stands for: an effort, or a model that takes none. */
  const leafOf=(model:string, effort?:string)=>effort!==undefined||modelIsLeaf(model)?leaf(model,effort??""):undefined;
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
    land();
  }
  function openProvider(key:string){
    setProvider(()=>key);
    setFamily(()=>undefined);
    go(settings()?"settings":"model");
  }
  function pickProvider(key:string){
    setChosen(()=>true);
    openProvider(key);
  }
  /** A row pressed. A leaf is the one place a choice applies: picking it closes the picker, or with
   * `toggle` checks or unchecks it. Any other model opens its efforts, asked for when not known yet. */
  async function press(model:string, effort?:string){
    const agent=provider();
    if(agent===undefined)return;
    setFamily(()=>model);
    const key=leafOf(model,effort);
    if(!key){
      go("effort");
      if(!effortsOn(model))await ask(model,agent);
      return;
    }
    if(props.toggle){props.toggle(key);return}
    setProblem(()=>"");
    const refusal=await props.pick?.({agent,model,effort:effort??""});
    if(refusal)setProblem(()=>refusal);
    else dialog.close();
  }
  /** The provider a typed-in model is asked of: the one fixed or picked by hand, else the one whose
   * model IDs start that way, else the one the picker is on. */
  const askedOf=(id:string)=>props.provider||chosen()?provider():tree().find(a=>a.models&&id.startsWith(a.models))?.key??provider();
  /** Asks the provider for a model and goes on with the one it takes, now that its efforts are known. */
  async function ask(id:string, agent=askedOf(id)){
    const opened=opening;
    if(!agent)throw "provider";
    setAsking(()=>({agent,id}));
    try{
      const model=await askModel(agent,id);
      if(opened!==opening||!dialog.open)return;
      if(agent!==provider())openProvider(agent);
      flush();
      if(settings())setTyped(()=>"");
      else if(effortsOn(model))await press(model);
      else{setFamily(()=>model);go("effort")}
    }finally{setAsking(()=>undefined);land()}
  }
  async function add(command:string){
    const added=await addProvider(command);
    openProvider(added.key);
    if(added.installed)await runRefresh(added.key);
  }
  /** Each step's rows by name, and what taking one does. */
  const steps:Record<Step,{rows:()=>{value:string; name:string}[]; take:(value:string)=>unknown}>={
    provider:{rows:()=>tree().map(a=>({value:a.key,name:a.name})),take:pickProvider},
    model:{rows:families,take:model=>press(model)},
    effort:{rows:efforts,take:effort=>family()===undefined?undefined:press(family()!,effort)},
    settings:{rows:()=>[],take:()=>{}},
  };
  /** The row a typed name stands for, by its value or its name in any case. */
  const rowOf=(text:string)=>{
    const lower=text.toLowerCase(), rows=steps[step()].rows();
    return rows.find(r=>r.value.toLowerCase()===lower)??rows.find(r=>r.name.toLowerCase()===lower);
  };
  /** Whether what is typed leaves a row in the pane of `at`: it narrows only the pane it is typed for. */
  const left=(at:Step, row:{value:string; name:string})=>{
    const text=step()===at?typed().trim().toLowerCase():"";
    return row.value.toLowerCase().includes(text)||row.name.toLowerCase().includes(text);
  };
  const label=()=>settings()&&!props.provider?"추가할 모델 ID나 프로바이더 명령 입력":inputLabel[step()];
  /** What typed text no row has can become, each as a row over the input; Enter takes the first. */
  const offers=():{label:string; take:()=>unknown}[]=>{
    const text=typed().trim();
    const asked=asking();
    if(asked)return [{label:`${name(asked.agent)}에 ${asked.id} 물어보는 중`,take:()=>{}}];
    if(!text)return step()==="effort"&&family()?[{label:"effort 없이 쓰기",take:()=>press(family()!,"")}]:[];
    if(step()==="effort"||rowOf(text))return [];
    const agent=askedOf(text);
    return [
      ...agent?[{label:`${name(agent)}에서 ${text} ${settings()?"추가":"쓰기"}`,take:()=>ask(text)}]:[],
      ...settings()&&!props.provider?[{label:`${text} 명령을 프로바이더로 추가`,take:()=>add(text)}]:[],
    ];
  };
  /** Does one thing the user asked for here, and says why when it fails. */
  async function run(act:()=>unknown){
    setProblem(()=>"");
    try{await act()}catch(e){setProblem(()=>reason(e))}
  }
  /** Takes what is typed: the row it names, else the first thing it can become. */
  function commit(){
    if(asking())return;
    const text=typed().trim(), row=text?rowOf(text):undefined;
    if(row){void run(()=>steps[step()].take(row.value));return}
    const offer=offers()[0];
    if(offer)void run(offer.take);
    else if(text)setProblem(()=>problems[step()==="effort"?"effort":"provider"]!);
  }
  /** Shows or hides a provider; one turned on is asked for its models. */
  const showAgent=(agent:AgentInfo, on:boolean)=>run(async()=>{
    await showKey(agent.key,on);
    if(!on)return;
    openProvider(agent.key);
    if(agent.installed)await runRefresh(agent.key);
  });
  /** Installs a provider; pressed again while it runs, shows the terminal tab it runs in. */
  const install=(agent:AgentInfo)=>run(()=>{
    const show=installOf(agent.key);
    if(!show)return installAgent(agent.key,agent.install!);
    dialog.close();
    show();
  });
  const picked="[data-focused],[data-at]";
  /** The pane of a step; in settings the providers'. */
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
  /** Up and down: the same control of the next row, the input under the last one. */
  function along(by:number){
    const at=document.activeElement, pane=focused()?.pane??(at===input?paneOf(step()):undefined);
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
    if(!to||to==="provider"&&props.provider||settings()&&to==="effort")return;
    if(at.dataset.leaf!==undefined&&by>0)return;
    const open=by>0&&!here.row!.querySelector(picked);
    if(open)here.controls[0]!.click();
    if(settings())land(to);
    else if(!open)go(to);
  }
  function place(){
    const rect=props.anchor().getBoundingClientRect();
    dialog.style.setProperty(css.centerX,rect.left+rect.width/2+"px");
    dialog.style.setProperty(css.centerY,rect.top+rect.height/2+"px");
  }
  /** Counts the times the picker opened: an answer that comes for an earlier one is let go. */
  let opening=0;
  function show(){
    opening++;
    setChosen(()=>false);
    const provider=props.provider??(props.picked.agent||props.agents.find(agentShown)?.key);
    setProvider(()=>provider);
    setFamily(()=>props.picked.model||undefined);
    // A fixed provider's row, where it is installed, is in settings only.
    go(props.provider&&tree()[0]?.installed===false?"settings":provider?"model":"provider");
    place();
    dialog.showModal();
    release??=register({ArrowUp:()=>along(-1),ArrowDown:()=>along(1),ArrowLeft:()=>across(-1),ArrowRight:()=>across(1)});
  }
  // A fixed provider changed while open: on to its models.
  createEffect(()=>props.provider,key=>{
    if(!key||!dialog?.open)return;
    openProvider(key);
  });
  onSettled(()=>{
    props.bind(show);
    const resized=()=>{if(dialog.open)place()};
    const narrowed=()=>setCompact(()=>media.matches);
    window.addEventListener("resize",resized);
    media.addEventListener("change",narrowed);
    return ()=>{window.removeEventListener("resize",resized);media.removeEventListener("change",narrowed);release?.()};
  });
  return <dialog ref={dialog} class={css.sheet} data-panes={props.provider?"2":"3"} aria-label={props.title??(props.provider?"실행 중인 모델":"새 세션 모델")}
    onClose={()=>{release?.();release=undefined}}
    onKeyDown={e=>{
      // A letter typed on a row goes to the input.
      if((e.target===dialog||e.target instanceof HTMLButtonElement)&&e.key.length===1&&e.key!==" "&&!e.ctrlKey&&!e.metaKey&&!e.altKey)input.focus();
    }}
    onClick={e=>{if(e.target===dialog)dialog.close()}}>
    <header class={css.bar}>
      <Show when={!settings()} fallback={<strong class={css.crumbs}>모델 설정</strong>}>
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
        <Show when={family()&&props.picked.effort&&props.picked.agent===provider()&&props.picked.model===family()}>
          <ChevronRight class={css.crumbArrow} aria-hidden="true"/>
          <span class={css.crumb}>{choiceName(effortsOn(props.picked.model),props.picked.effort)}</span>
        </Show>
      </nav>
      </Show>
      <div class={css.barActions}>
        <Show when={settings()&&props.refresh}>
          <button class={css.icon} type="button" aria-label="모델 목록 새로고침" data-tip="모델 목록 새로고침"
            data-busy={refreshing()?"yes":undefined} disabled={disabled()||refreshing()}
            onClick={()=>void run(()=>runRefresh())}><RotateCw aria-hidden="true"/></button>
        </Show>
        <button class={css.icon} type="button" aria-label="모델 설정" data-tip="모델 설정" aria-pressed={settings()?"true":"false"}
          onClick={()=>go(settings()?provider()?"model":"provider":"settings")}><Settings aria-hidden="true"/></button>
        <button class={css.icon} type="button" aria-label="닫기" onClick={()=>dialog.close()}><X aria-hidden="true"/></button>
      </div>
    </header>
    <div class={css.viewport}>
      <div ref={track} class={css.track} data-stage={stage()}>
        <section class={css.pane} aria-label="프로바이더" inert={stage()==="efforts"}>
          <ul class={css.list}>
            <For each={tree().filter(a=>left("provider",{value:a.key,name:a.name}))} keyed={agent=>agent.key}>{agent=>
              <li class={css.item}>
                <button class={css.row} disabled={disabled()}
                  data-focused={provider()===agent().key?"yes":undefined}
                  data-off={settings()&&!agent().installed?"yes":undefined}
                  onClick={()=>pickProvider(agent().key)}>
                  <ProviderIcon provider={agent().key} name={agent().name} class={css.providerIcon}/>
                  <span class={css.name}>{agent().name}</span>
                  <Show when={!settings()&&agent().installed}><ChevronRight class={css.chevron}/></Show>
                </button>
                <Show when={!agent().installed}>
                  <button class={css.install} type="button" data-tip={installOf(agent().key)?"터미널 보기":agent().install??undefined}
                    disabled={!agent().install||!can("manage")} onClick={()=>void install(agent())}>{installOf(agent().key)?"설치 중":"설치 필요"}</button>
                </Show>
                <Show when={settings()}>
                  <Show when={agent().custom}>
                    <button class={css.icon} type="button" aria-label={agent().name+" 삭제"} disabled={disabled()}
                      onClick={()=>void run(async()=>{const gone=agent().key;await removeProvider(gone);if(provider()===gone)setProvider(()=>undefined)})}><X aria-hidden="true"/></button>
                  </Show>
                  <Shown name={agent().name} on={agentShown(agent())} disabled={disabled()} set={on=>void showAgent(agent(),on)}/>
                </Show>
              </li>}
            </For>
          </ul>
        </section>
        <section class={css.pane} aria-label="모델">
          <Show when={provider()} keyed fallback={<p class={css.note}>프로바이더를 고르세요.</p>}>{key=>
            <ul class={css.list} data-enter>
              <For each={families().filter(m=>left("model",m))} keyed={c=>c.value}>{m=>
                <li class={css.item}>
                  <Show when={settings()} fallback={
                    <button class={css.row} disabled={disabled()} data-tip={m().description}
                      {...rowState(leafOf(m().value),family()===m().value)} data-at={family()===m().value?"":undefined}
                      data-leaf={modelIsLeaf(m().value)?"":undefined}
                      data-marked={modelMarked(m().value)?"yes":undefined}
                      onClick={()=>void run(()=>press(m().value))}>
                      <Leaf name={m().name} memo={modelIsLeaf(m().value)?memo(leaf(m().value)):undefined}/>
                    </button>}>
                    <span class={css.row}><span class={css.name}>{m().name}</span></span>
                    <Show when={m().custom}>
                      <button class={css.icon} type="button" aria-label={m().name+" 삭제"} disabled={disabled()}
                        onClick={()=>void run(()=>forget(key,modelOption()!.id,m().value))}><X aria-hidden="true"/></button>
                    </Show>
                    <Shown name={m().name} on={modelShown(key,m().value)} disabled={disabled()}
                      set={on=>void run(()=>showKey(`${key}/${m().value}`,on))}/>
                  </Show>
                </li>}
              </For>
            </ul>}
          </Show>
        </section>
        <section class={css.pane} aria-label="Effort" inert={!effortsIn()}>
          <Show when={effortsIn()&&family()} keyed fallback={<p class={css.note}>모델을 고르세요.</p>}>{_=>
            <ul class={css.list}>
              <For each={efforts().filter(e=>left("effort",e))} keyed={c=>c.value}>{e=>
                <li class={css.item}>
                  <button class={css.row} disabled={disabled()} data-tip={e().description}
                    {...rowState(leaf(family()!,e().value),isPicked(e().value))} data-at={isPicked(e().value)?"":undefined}
                    data-marked={memo(leaf(family()!,e().value))!==undefined?"yes":undefined}
                    onClick={()=>void run(()=>press(family()!,e().value))}>
                    <Leaf name={e().name} memo={memo(leaf(family()!,e().value))}/>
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
      <input ref={input} aria-label={label()} placeholder={label()} disabled={props.disabled} readonly={!!asking()} value={typed()}
        spellcheck={false} autocapitalize="none" autocomplete="off"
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
