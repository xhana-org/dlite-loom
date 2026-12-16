import { createSignal, For, onSettled, Show } from "solid-js";
import ChevronDown from "@lucide/solid/icons/chevron-down";
import { responsive } from "../tokens/responsive";
import { Dropdown } from "./Dropdown";
import * as css from "./CompactDropdown.css";

export function CompactDropdown(props:{
  label:string;
  options:readonly {value:string; label:string}[];
  value:string|undefined;
  disabled?:boolean;
  variant?:"field"|"quiet"|"inline";
  pick:(value:string)=>void;
}){
  const media = window.matchMedia(responsive.compact);
  const [compact,setCompact] = createSignal(media.matches);
  const [draft,setDraft] = createSignal<string>();
  let sheet!:HTMLDialogElement, wheel!:HTMLDivElement;
  const selected = () => props.options.find(item=>item.value===props.value);
  const pending = () => props.options.find(item=>item.value===draft());
  const disabled = () => !!props.disabled || !props.options.length;
  onSettled(()=>{
    const resize = () => setCompact(()=>media.matches);
    media.addEventListener("change",resize);
    return ()=>media.removeEventListener("change",resize);
  });

  function center(index:number){
    const row = wheel.children[index] as HTMLElement|undefined;
    if(!row)return;
    wheel.scrollTop = row.offsetTop - (wheel.clientHeight-row.offsetHeight)/2;
    setDraft(()=>props.options[index]?.value);
  }
  function open(){
    sheet.showModal();
    center(Math.max(0,props.options.findIndex(item=>item.value===props.value)));
    wheel.focus({preventScroll:true});
  }
  function confirm(){
    const item = pending();
    if(!item || disabled())return;
    sheet.close();
    if(item.value!==props.value)props.pick(item.value);
  }
  function navigate(e:KeyboardEvent){
    const index = props.options.findIndex(item=>item.value===draft());
    switch(e.key){
      case "ArrowDown": center(index+1); break;
      case "ArrowUp": center(index-1); break;
      case "Home": center(0); break;
      case "End": center(props.options.length-1); break;
      case "Enter": confirm(); break;
      default: return;
    }
    e.preventDefault();
  }
  return <Show when={compact()} fallback={
    <Dropdown class={css.field} data-dropdown={props.variant ?? "field"} aria-label={props.label} disabled={disabled()}
      onChange={e=>props.pick(e.currentTarget.value)}>
      <For each={props.options} keyed={item=>item.value}>{item=>
        <option value={item().value} selected={item().value===props.value}>{item().label}</option>}
      </For>
    </Dropdown>
  }>
    <button type="button" class={css.trigger} disabled={disabled()} aria-haspopup="dialog"
      aria-label={props.label+" · "+(selected()?.label??"선택")} onClick={open}>
      <span>{selected()?.label??"선택"}</span><ChevronDown/>
    </button>
    <dialog ref={sheet} class={css.sheet} aria-label={props.label} onClick={e=>{
      if(e.target===sheet && e.clientY<sheet.getBoundingClientRect().top)sheet.close();
    }}>
      <div class={css.actions}>
        <button type="button" onClick={()=>sheet.close()}>취소</button>
        <strong>{props.label}</strong>
        <button type="button" disabled={disabled()||!pending()} onClick={confirm}>완료</button>
      </div>
      <div class={css.track}>
        <div ref={wheel} class={css.wheel} tabindex={0} role="listbox" aria-label={props.label}
          onKeyDown={navigate} onScroll={()=>{
            const height = wheel.firstElementChild?.getBoundingClientRect().height;
            if(!height)return;
            const index = Math.max(0,Math.min(props.options.length-1,Math.round(wheel.scrollTop/height)));
            setDraft(()=>props.options[index]?.value);
          }}>
          <For each={props.options} keyed={item=>item.value}>{(item,index)=>
            <div role="option" class={css.row} aria-selected={item().value===draft()?"true":"false"}
              onClick={()=>center(index())}>{item().label}</div>}
          </For>
        </div>
      </div>
      <div class={css.preview} aria-live="polite">{pending()?.label}</div>
    </dialog>
  </Show>;
}
