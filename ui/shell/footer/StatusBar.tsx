import { createSignal, For, onSettled, Show } from "solid-js";
import { quotaSnapshot, refreshQuota, type QuotaReport } from "../../services/quota";
import { changeSetting, setting } from "../../shared/state/settings";
import { ERRORS, level, percent, span, visible } from "../../shared/quotaFormat";
import { closeDialog, openDialog } from "../../shared/interactions/dialog";
import { buildQuotaDialog } from "../../shared/interactions/dialogs";
import * as css from "./StatusBar.css";

/** The backend decides when each agent is read again; this only asks for the latest answer. */
const POLL_MS = 60_000;

export function StatusBar() {
  const [reports,setReports] = createSignal<QuotaReport[]>([]);
  const used = () => setting("usage.showUsed");
  const [busy,setBusy] = createSignal<string|null>(null);
  const load = () => quotaSnapshot().then(next=>setReports(()=>next)).catch(console.error);
  onSettled(()=>{
    void load();
    const clock = window.setInterval(()=>void load(),POLL_MS);
    return ()=>clearInterval(clock);
  });
  async function refresh(agent:string) {
    if(busy())return;
    setBusy(()=>agent);
    try{
      const next = await refreshQuota(agent);
      if(next)setReports(list=>list.map(r=>r.agent===agent?next:r));
    }catch(error){console.error(error)}
    setBusy(()=>null);
  }
  function choose(next:boolean) {
    changeSetting("usage.showUsed",next).catch(console.error);
  }
  const shown = () => visible(reports());
  const open = () => openDialog("quota",()=>buildQuotaDialog({
    reports:shown(), used:used(), busy:busy(), choose, refresh, close:()=>closeDialog("quota"),
  }));
  return (
    <footer class={css.bar}>
      <button class={css.summary} data-tip="사용량 자세히 보기" onClick={open}>
        <For each={shown()} fallback="사용량">{r=>(
          <span>
            <b>{r.name}</b>{" "}
            <Show when={!r.error} fallback={r.error?ERRORS[r.error]:""}>
              <Show when={r.windows.length} fallback="조회 전">
                <For each={r.windows.filter(w=>w.summary)}>{(w,i)=>(
                  <>{i()?" · ":""}<span class={w.label === "five_hour" || w.label === "seven_day" ? css.period : undefined}>{span(w)}{" "}</span><span class={css.level[level(w)]}>{percent(w,used())}%</span></>
                )}</For>
              </Show>
            </Show>
          </span>
        )}</For>
        <Show when={shown().length}><span>{used()?"사용됨":"남음"}</span></Show>
      </button>
    </footer>
  );
}
