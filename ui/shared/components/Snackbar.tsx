import X from "@lucide/solid/icons/x";
import { Show } from "solid-js";
import * as css from "./Snackbar.css";

export function Snackbar(props:{message:string; dismiss:()=>void; urgent?:boolean}) {
  return <Show when={props.message}>
    <div class={css.snack} role={props.urgent?"alert":"status"}>
      <span>{props.message}</span>
      <button type="button" aria-label="알림 닫기" onClick={props.dismiss}><X/></button>
    </div>
  </Show>;
}
