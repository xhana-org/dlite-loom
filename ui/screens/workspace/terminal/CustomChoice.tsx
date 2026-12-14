import { createSignal, For, Show } from "solid-js";
import { loadCatalog, saveEntry, type Catalog, type Choice } from "../../../services/agents";
import { Dropdown } from "../../../shared/components/Dropdown";
import { providerOf } from "./agentChoice";
import * as css from "./CustomChoice.css";

export const CUSTOM = "*custom";
export const REMOVE = "*remove";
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
      <Dropdown aria-label="모델 공급자" onChange={e=>{const key=e.currentTarget.value;setProvider(()=>key)}}>
        <For each={agents()?.providers??[]}>{p=><option value={p.key} selected={p.key===provider()}>{p.name}</option>}</For>
      </Dropdown>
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
