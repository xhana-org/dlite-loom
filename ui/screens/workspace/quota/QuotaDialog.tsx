import { For, onSettled, Show } from "solid-js";
import type { QuotaReport } from "../../../services/quota";
import { grow, muted } from "../Workspace.css";
import { ERRORS, NAMES, level, percent, resetTime, windowName } from "./format";
import * as css from "./Quota.css";

type Props = {
  reports:QuotaReport[];
  used:boolean;
  busy:string|null;
  choose:(used:boolean)=>void;
  refresh:(agent:QuotaReport["agent"])=>void;
  close:()=>void;
};

export function QuotaDialog(props:Props) {
  let panel:HTMLDialogElement|undefined;
  onSettled(()=>{
    const element = panel;
    if(!element)return;
    const cancel = (event:Event) => { event.preventDefault(); props.close(); };
    element.addEventListener("cancel",cancel);
    element.showModal();
    return ()=>{ element.removeEventListener("cancel",cancel); element.close(); };
  });
  return (
    <dialog class={css.dialog} aria-labelledby="quota-heading" ref={panel}>
      <div class={css.header}>
        <strong class={grow} id="quota-heading">에이전트 사용량</strong>
        <button aria-pressed={!props.used?"true":"false"} onClick={()=>props.choose(false)}>남음</button>
        <button aria-pressed={props.used?"true":"false"} onClick={()=>props.choose(true)}>사용됨</button>
        <button onClick={()=>props.close()}>닫기</button>
      </div>
      <For each={props.reports} fallback={<p class={muted}>로그인된 에이전트가 없습니다.</p>}>{r=>(
        <section class={css.agent}>
          <div class={css.agentHead}>
            <strong class={grow}>{NAMES[r.agent]}</strong>
            <Show when={r.fetched_at}>{at=><span class={muted}>{new Date(at()*1000).toLocaleTimeString()} 조회</span>}</Show>
            <button disabled={props.busy!==null} onClick={()=>props.refresh(r.agent)}>
              {props.busy===r.agent?"조회 중…":"다시 조회"}
            </button>
          </div>
          <Show when={!r.error} fallback={<p class={muted}>{r.error?ERRORS[r.error]:""}</p>}>
            <Show when={r.windows.length} fallback={<p class={muted}>{r.manual?"다시 조회를 누르면 읽어요. 조회할 때마다 구글 쪽 쿼터가 갱신돼요.":"사용량 없음"}</p>}>
              <For each={r.windows}>{w=>(
                <div class={css.row}>
                  <span>{windowName(w)}</span>
                  <div class={css.track}><div class={`${css.fill} ${css.level[level(w)]}`} style={{width:`${percent(w,props.used)}%`}}/></div>
                  <span class={css.level[level(w)]}>{percent(w,props.used)}%</span>
                  <Show when={resetTime(w)}>{t=><span class={css.reset}>{t()} 초기화</span>}</Show>
                </div>
              )}</For>
            </Show>
          </Show>
        </section>
      )}</For>
    </dialog>
  );
}
