import ChevronRight from "@lucide/solid/icons/chevron-right";
import X from "@lucide/solid/icons/x";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { addProvider, agents, plainWord, rememberEntry, type Part } from "../session/agentCatalog";
import { providerOf } from "../session/agentChoice";
import { familyKey, modelKey, recentFirst, type ChatModel } from "../session/newChat";
import * as css from "./ModelPicker.css";

const problems:Record<string,string>={
  word:"공백 없이 영문, 숫자, . _ - : / 로 128자 이내 (첫 글자 - 불가)",
  choice:"이 이름은 쓸 수 없습니다.",
  busy:"목록이 가득 찼습니다.",
  effort:"이 모델은 effort를 골라야 합니다.",
};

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
    }catch(e){setProblem(()=>problems[String(e)]??"추가하지 못했습니다.")}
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

/** The model for a new session, as three panes that slide two at a time: providers and models
 * first; a model slides them over to models and efforts. Providers and models are the most
 * recently started first. Opens centred on `anchor`, and from the bottom on a phone.
 * With `provider` (a running agent, which cannot change CLI) it opens on models and efforts only. */
export function ModelPicker(props:{
  models:ChatModel[]; picked?:ChatModel; disabled:boolean; anchor:()=>HTMLElement; provider?:string;
  bind:(open:()=>void)=>void; pick:(key:string)=>void; remove:(choice:ChatModel, part:Part)=>void;
}){
  let dialog!:HTMLDialogElement;
  // Providers typed in with no model yet show with only their input line.
  const tree=createMemo(()=>{
    const listed=recentFirst(props.models.filter(m=>m.model),agents()?.recent??[]);
    const empty=(agents()?.providers??[]).filter(p=>p.custom&&!listed.some(b=>b.provider===p.key))
      .map(p=>({provider:p.key,families:[] as ChatModel[]}));
    const all=[...listed,...empty];
    if(!props.provider)return all;
    return [all.find(b=>b.provider===props.provider)??{provider:props.provider,families:[] as ChatModel[]}];
  });
  /** 0: providers | models · 1: models | efforts. */
  const [stage,setStage]=createSignal<0|1>(0);
  const [provider,setProvider]=createSignal<string>();
  const [family,setFamily]=createSignal<string>();
  const families=createMemo(()=>tree().find(b=>b.provider===provider())?.families??[]);
  const focused=createMemo(()=>props.models.find(m=>familyKey(m)===family()));
  const efforts=createMemo(()=>{
    const f=focused();
    return f?props.models.filter(m=>m.effort&&familyKey(m)===familyKey(f)):[];
  });
  const agent=(key:string)=>providerOf(agents(),key);
  const name=(key:string)=>agent(key)?.name??key;
  const saved=(m:ChatModel)=>agent(m.provider)?.models.find(x=>x.id===m.model);
  const isPicked=(m:ChatModel)=>!!props.picked&&modelKey(m)===modelKey(props.picked);
  /** The tip for a model: its note when it has one effort row (or none). */
  const modelTip=(m:ChatModel)=>{
    const rows=props.models.filter(x=>familyKey(x)===familyKey(m));
    return rows.length===1?rows[0]!.when:undefined;
  };
  function openProvider(key:string){
    setProvider(()=>key);
    setFamily(()=>undefined);
    setStage(()=>0);
  }
  function openModel(m:ChatModel){
    setFamily(()=>familyKey(m));
    setStage(()=>1);
  }
  /** Typing goes on in the next input line: provider → its model → that model's effort. */
  function typeNext(step:string){
    requestAnimationFrame(()=>dialog.querySelector<HTMLInputElement>(`input[data-step="${CSS.escape(step)}"]`)?.focus());
  }
  /** The effort pane is the one place a choice applies: picking an effort closes the picker. */
  function chooseEffort(m:ChatModel){
    props.pick(modelKey(m));
    dialog.close();
  }
  /** Enter in the effort line: a typed effort is saved and applies; nothing typed applies the model
   * as it runs without one, when it can. */
  async function typedEffort(model:ChatModel, effort:string){
    if(!effort){
      const bare=props.models.find(m=>!m.effort&&familyKey(m)===familyKey(model));
      if(!bare)throw "effort";
      return chooseEffort(bare);
    }
    const next={provider:model.provider,model:model.model,effort};
    await rememberEntry(next);
    chooseEffort(next);
  }
  function place(){
    const rect=props.anchor().getBoundingClientRect();
    dialog.style.setProperty(css.centerX,rect.left+rect.width/2+"px");
    dialog.style.setProperty(css.centerY,rect.top+rect.height/2+"px");
  }
  function show(){
    setProvider(()=>props.provider??props.picked?.provider??tree()[0]?.provider);
    setFamily(()=>props.picked&&familyKey(props.picked));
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
          <button class={css.crumb} disabled={stage()===0||!!props.provider} onClick={()=>setStage(()=>0)}>{name(key())}</button>}
        </Show>
        <Show when={focused()}>{model=>
          <>
            <ChevronRight class={css.crumbArrow} aria-hidden="true"/>
            <button class={css.crumb} disabled={stage()===1} onClick={()=>setStage(()=>1)}>{model().model}</button>
          </>}
        </Show>
        <Show when={focused()&&props.picked?.effort&&props.picked.provider===focused()!.provider&&props.picked.model===focused()!.model}>
          <ChevronRight class={css.crumbArrow} aria-hidden="true"/>
          <span class={css.crumb}>{props.picked!.effort}</span>
        </Show>
      </nav>
      <button class={css.icon} aria-label="닫기" onClick={()=>dialog.close()}><X/></button>
    </header>
    <div class={css.viewport}>
      <div class={css.track} data-stage={stage()}>
        <section class={css.pane} aria-label="프로바이더" inert={stage()!==0||!!props.provider}>
          <ul class={css.list}>
            <For each={tree()} keyed={branch=>branch.provider}>{branch=>
              <li class={css.item}>
                <button class={css.row} disabled={props.disabled}
                  data-focused={provider()===branch().provider?"yes":undefined}
                  onClick={()=>openProvider(branch().provider)}>
                  <span class={css.name}>{name(branch().provider)}</span>
                  <ChevronRight class={css.chevron}/>
                </button>
              </li>}
            </For>
            <AddLine label="프로바이더 입력" step="provider" disabled={props.disabled} add={async key=>{
              await addProvider(key);
              openProvider(key);
              typeNext("model");
            }}/>
          </ul>
        </section>
        <section class={css.pane} aria-label="모델">
          <Show when={provider()} keyed fallback={<p class={css.note}>프로바이더를 고르세요.</p>}>{key=>
            <ul class={css.list} data-enter>
              <For each={families()} keyed={familyKey}>{m=>
                <li class={css.item}>
                  <button class={css.row} disabled={props.disabled} data-tip={modelTip(m())}
                    data-focused={family()===familyKey(m())?"yes":undefined}
                    onClick={()=>openModel(m())}>
                    <span class={css.name}>{m().model}</span>
                    <ChevronRight class={css.chevron}/>
                  </button>
                  <Show when={saved(m())?.custom}>
                    <button class={css.icon} aria-label={m().model+" 빼기"} disabled={props.disabled}
                      onClick={()=>props.remove(m(),"model")}><X/></button>
                  </Show>
                </li>}
              </For>
              <Show when={agent(key)}>
                <AddLine label="모델명 입력" step="model" disabled={props.disabled} add={async model=>{
                  const next={provider:key,model,effort:""};
                  await rememberEntry(next);
                  openModel(next);
                  typeNext("effort");
                }}/>
              </Show>
            </ul>}
          </Show>
        </section>
        <section class={css.pane} aria-label="Effort" inert={stage()!==1}>
          <Show when={stage()===1&&focused()} keyed fallback={<p class={css.note}>모델을 고르세요.</p>}>{model=>
            <ul class={css.list}>
              <For each={efforts()} keyed={modelKey}>{m=>
                <li class={css.item}>
                  <button class={css.row} disabled={props.disabled} data-tip={m().when}
                    aria-current={isPicked(m())?"true":undefined} onClick={()=>chooseEffort(m())}>
                    <span class={css.name}>{m().effort}</span>
                  </button>
                  <Show when={saved(m())?.custom_efforts.includes(m().effort)}>
                    <button class={css.icon} aria-label={m().effort+" 빼기"} disabled={props.disabled}
                      onClick={()=>props.remove(m(),"effort")}><X/></button>
                  </Show>
                </li>}
              </For>
              <AddLine label="effort 입력 · 비우고 Enter면 effort 없이" step="effort" blank disabled={props.disabled}
                add={effort=>typedEffort(model,effort)}/>
            </ul>}
          </Show>
        </section>
      </div>
    </div>
  </dialog>;
}
