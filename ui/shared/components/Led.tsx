import type { LedState } from "../interactions/dialog";
import * as css from "./Led.css";

/** 연결 상태 점. label은 읽어 주는 상태 이름이다. */
export function Led(props:{state:LedState; label:string}) {
  return <span class={css.led} role="status" data-state={props.state} aria-label={props.label} data-tip={props.label}/>;
}
