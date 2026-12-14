import { createSignal, For, Show } from "solid-js";
import { loadCatalog, saveEntry, type Catalog, type Choice } from "../../../services/agents";
import { providerOf } from "./agentChoice";
import * as css from "./CustomChoice.css";

export type Part = "model" | "effort";

const [agents,setAgents] = createSignal<Catalog>();
export { agents };
let loading:Promise<void>|undefined;
export function ensureAgents(){
  if(agents())return Promise.resolve();
  return loading ??= loadCatalog().then(data=>setAgents(()=>data)).then(()=>{}).finally(()=>{loading=undefined});
}

export async function forgetEntry(choice:Choice, part:Part){
  const {provider,model,effort}=choice;
  const next=await saveEntry({provider,model,effort:part==="effort"?effort:undefined},true);
  setAgents(()=>next);
}

export async function rememberEntry({provider,model,effort}:Choice){
  const next=await saveEntry({provider,model,effort:effort||undefined});
  setAgents(()=>next);
}

export function CustomChoice(props:{
  part:Part; current:Choice; fixedProvider?:boolean;
  cancel:()=>void; added:(choice:Choice)=>void;
}){
  const addingModel=props.part==="model";
  const [provider,setProvider]=createSignal(props.current.provider||agents()?.providers[0]?.key||"");
  const [problem,setProblem]=createSignal("");
  const title=addingModel?"전체 모델명":"Effort";
  let field!:HTMLInputElement;
  function save(){
    const text=field.value.trim();
    if(!/^(?!-)[A-Za-z0-9._:/-]{1,128}$/.test(text)){
      setProblem(()=>"공백 없이 영문, 숫자, . _ - : / 로 128자 이내로 입력하세요. 첫 글자에는 -를 쓸 수 없습니다.");
      field.focus();
      return;
    }
    props.added({provider:provider(),model:addingModel?text:props.current.model,effort:addingModel?"":text});
  }
  return <div class={css.customChoice} role="group" aria-label={title+" 직접 입력"}>
    <Show when={addingModel&&!props.fixedProvider} fallback={<span>{addingModel?providerOf(agents(),provider())?.name:props.current.model}</span>}>
      <fieldset><legend>모델 공급자</legend>
        <For each={agents()?.providers??[]}>{p=><button aria-pressed={p.key===provider()?"true":"false"} onClick={()=>setProvider(()=>p.key)}>{p.name}</button>}</For>
      </fieldset>
    </Show>
    <input ref={el=>{field=el;requestAnimationFrame(()=>el.focus())}} aria-label={title}
      placeholder={addingModel?"CLI에서 쓰는 전체 모델명을 입력하세요":"Effort 값 입력 (예: high)"}
      spellcheck={false} autocapitalize="none" autocomplete="off" onKeyDown={e=>{
        if(e.isComposing)return;
        if(e.key==="Enter"){e.preventDefault();e.stopPropagation();save()}
        if(e.key==="Escape"){e.preventDefault();e.stopPropagation();props.cancel()}
      }}/>
    <button disabled={!provider()} onClick={()=>save()}>적용</button>
    <button data-quiet onClick={props.cancel}>취소</button>
    <Show when={problem()}><span role="alert">{problem()}</span></Show>
  </div>;
}

export function ChoiceOptions(props:{
  part:Part; options:{value:string;label:string}[]; selected:string|undefined;
  disabled:boolean; custom:boolean; removable?:boolean;
  pick:(value:string)=>void; edit:(part:Part)=>void; remove:(part:Part)=>void;
}){
  const model=props.part==="model";
  return <fieldset disabled={props.disabled}>
    <legend>{model?"모델":"Effort"}</legend>
    <For each={props.options} keyed={item=>item.value}>{item=>
      <button aria-pressed={props.selected===item().value?"true":"false"} onClick={()=>props.pick(item().value)}>{item().label}</button>}
    </For>
    <Show when={props.custom}><button onClick={()=>props.edit(props.part)}>{model?"전체 모델명":"Effort"} 직접 입력…</button></Show>
    <Show when={props.removable}><button onClick={()=>props.remove(props.part)}>{model?"사용자 모델 목록에서 빼기":"이 Effort 빼기"}</button></Show>
  </fieldset>;
}
