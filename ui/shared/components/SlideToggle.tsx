import type { JSX } from "@solidjs/web";
import { createEffect, For } from "solid-js";
import * as css from "./SlideToggle.css";

export function SlideToggle(props:{
  label:string;
  options:readonly {value:string;label:string;icon?:JSX.Element}[];
  value:string;
  pick:(value:string)=>void;
}) {
  const index = () => Math.max(0,props.options.findIndex(o => o.value === props.value));
  let thumb!: HTMLSpanElement;
  createEffect(() => [props.options.length, index()] as const, ([count, active]) => {
    thumb.style.setProperty("--option-count", String(Math.max(1, count)));
    thumb.style.setProperty("--active-index", String(active));
  });
  return <div class={css.track} role="group" aria-label={props.label}>
    <span class={css.thumb} aria-hidden="true" ref={thumb}/>
    <For each={props.options} keyed={o=>o.value}>{opt =>
      <button type="button" aria-pressed={props.value===opt().value?"true":"false"}
        onClick={()=>props.pick(opt().value)}>{opt().icon}{opt().label}</button>}
    </For>
  </div>;
}
