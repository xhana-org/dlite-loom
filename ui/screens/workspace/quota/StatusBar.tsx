import { createSignal, For, onSettled, Show } from "solid-js";
import { native } from "../../../services/external";
import { quotaSnapshot, quotaView, refreshQuota, saveQuotaView, type QuotaReport } from "../../../services/quota";
import { ERRORS, NAMES, level, percent, span, visible } from "./format";
import { QuotaDialog } from "./QuotaDialog";
import * as css from "./Quota.css";

/** The backend decides when Claude and Codex are read again; this only asks for the latest answer. */
const POLL_MS = 60_000;

export function StatusBar() {
  const [reports,setReports] = createSignal<QuotaReport[]>([]);
  const [used,setUsed] = createSignal(false);
  const [open,setOpen] = createSignal(false);
  const [busy,setBusy] = createSignal<string|null>(null);
  const load = () => quotaSnapshot().then(next=>setReports(()=>next)).catch(console.error);
  onSettled(()=>{
    if(!native)return;
    quotaView().then(next=>setUsed(()=>next)).catch(console.error);
    void load();
    const clock = window.setInterval(()=>void load(),POLL_MS);
    return ()=>clearInterval(clock);
  });
  async function refresh(agent:QuotaReport["agent"]) {
    if(busy())return;
    setBusy(()=>agent);
    try{
      const next = await refreshQuota(agent);
      if(next)setReports(list=>list.map(r=>r.agent===agent?next:r));
    }catch(error){console.error(error)}
    setBusy(()=>null);
  }
  function choose(next:boolean) {
    setUsed(()=>next);
    saveQuotaView(next).catch(console.error);
  }
  const shown = () => visible(reports());
  return (
    <footer class={css.bar}>
      <button class={css.summary} title="사용량 자세히 보기" onClick={()=>setOpen(()=>true)}>
        <For each={shown()} fallback="사용량">{r=>(
          <span>
            <b>{NAMES[r.agent]}</b>{" "}
            <Show when={!r.error} fallback={r.error?ERRORS[r.error]:""}>
              <Show when={r.windows.length} fallback="조회 전">
                <For each={r.windows.filter(w=>w.summary)}>{(w,i)=>(
                  <>{i()?" · ":""}{span(w)} <span class={css.level[level(w)]}>{percent(w,used())}%</span></>
                )}</For>
              </Show>
            </Show>
          </span>
        )}</For>
        <Show when={shown().length}><span>{used()?"사용됨":"남음"}</span></Show>
      </button>
      <Show when={open()}>
        <QuotaDialog reports={shown()} used={used()} busy={busy()} choose={choose} refresh={refresh} close={()=>setOpen(()=>false)}/>
      </Show>
    </footer>
  );
}
