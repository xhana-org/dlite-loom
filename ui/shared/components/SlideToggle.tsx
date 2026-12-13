import type { JSX } from "@solidjs/web";
import { For } from "solid-js";
import * as css from "./SlideToggle.css";

export function SlideToggle(props:{
  label:string;
  options:readonly {value:string;label:string;icon?:JSX.Element}[];
  value:string;
  pick:(value:string)=>void;
}) {
  const index = () => Math.max(0,props.options.findIndex(o => o.value === props.value));
  return <div class={css.track} role="group" aria-label={props.label}>
    <span class={css.thumb} aria-hidden="true" style={{
      width:100/Math.max(1,props.options.length)+"%",
      transform:`translateX(${index()*100}%)`,
    }}/>
    <For each={props.options} keyed={o=>o.value}>{opt =>
      <button type="button" aria-pressed={props.value===opt().value?"true":"false"}
        onClick={()=>props.pick(opt().value)}>{opt().icon}{opt().label}</button>}
    </For>
  </div>;
}
