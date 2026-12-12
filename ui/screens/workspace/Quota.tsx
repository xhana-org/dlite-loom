import { createSignal, For, onSettled, Show } from "solid-js";
import { native } from "../../services/external";
import { quotaSnapshot, refreshQuota, type QuotaReport, type QuotaWindow } from "../../services/quota";
import * as css from "./Quota.css";

const NAMES = { claude:"Claude", codex:"Codex", antigravity:"Antigravity" } as const;
const LABELS: Record<string,string> = { five_hour:"5h", seven_day:"주간", seven_day_opus:"주간 Opus", seven_day_sonnet:"주간 Sonnet" };
const ERRORS = { SIGNED_OUT:"로그인 없음", EXPIRED:"토큰 만료", REJECTED:"거절됨", FAILED:"조회 실패" } as const;
/** The backend decides when Claude and Codex are read again; this only asks for the latest answer. */
const POLL_MS = 60_000;

const label = (w:QuotaWindow) => LABELS[w.label] ?? w.label;
const tone = (pct:number) => pct >= 90 ? css.full : pct >= 70 ? css.warn : undefined;
const resets = (w:QuotaWindow) => w.resets_at ? `${label(w)} 초기화 ${new Date(w.resets_at*1000).toLocaleString()}` : label(w);

export function Quota() {
  const [reports,setReports] = createSignal<QuotaReport[]>([]);
  const [busy,setBusy] = createSignal<string|null>(null);
  const load = () => quotaSnapshot().then(next=>setReports(()=>next)).catch(console.error);
  async function refresh(agent:QuotaReport["agent"]) {
    if(busy())return;
    setBusy(()=>agent);
    try{
      const next = await refreshQuota(agent);
      if(next)setReports(list=>list.map(r=>r.agent===agent?next:r));
    }catch(error){console.error(error)}
    setBusy(()=>null);
  }
  onSettled(()=>{
    if(!native)return;
    void load();
    const clock = window.setInterval(()=>void load(),POLL_MS);
    return ()=>clearInterval(clock);
  });
  // An agent with no local sign-in is one the user does not run here, so it is left out.
  const shown = () => reports().filter(r=>r.error!=="SIGNED_OUT" && (r.manual || r.fetched_at!==null));
  return (
    <span class={css.quota}>
      <For each={shown()}>{r=>(
        <button title={[...r.windows.map(resets),"클릭하면 다시 조회"].join("\n")} disabled={busy()===r.agent} onClick={()=>void refresh(r.agent)}>
          <b>{NAMES[r.agent]}</b>{" "}
          <Show when={busy()!==r.agent} fallback="조회 중…">
            <Show when={!r.error} fallback={r.error?ERRORS[r.error]:""}>
              <Show when={r.windows.length} fallback={r.manual?"↻":""}>
                <For each={r.windows}>{(w,i)=>(
                  <>{i()?" · ":""}{label(w)} <span class={tone(w.used_pct)}>{Math.round(w.used_pct)}%</span></>
                )}</For>
              </Show>
            </Show>
          </Show>
        </button>
      )}</For>
    </span>
  );
}
