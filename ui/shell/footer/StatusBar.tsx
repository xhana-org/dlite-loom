import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import { quotaSnapshot, refreshAllQuota, refreshQuota, type QuotaReport } from "../../services/quota";
import { changeSetting, setting } from "../../shared/state/settings";
import { accountParts } from "../../shared/accounts";
import { accountLabel, ensureRegistry, registry } from "../../shared/state/agentRegistry";
import { resetAsked, toggleResetAlert } from "../../shared/state/resetAlerts";
import { everyWithActivity, MIN_POLL_INTERVAL_MS } from "../../shared/state/userActivity";
import { ERRORS, level, percent, sortReports, span } from "../../shared/quotaFormat";
import { closeDialog, openDialog } from "../../shared/interactions/dialog";
import { buildQuotaDialog } from "../../shared/interactions/dialogs";
import { ProviderIcon } from "../../shared/components/ProviderIcon";
import * as css from "./StatusBar.css";

const ORDER_KEY = "loom.quotaOrder";
const MIN_AUTO_POLL_MINUTES = 2;
const NOTICE_MS = 4_000;

function readOrder(): string[] {
  try {
    const raw = localStorage.getItem(ORDER_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function logQuotaErrors(source: string, reports: readonly QuotaReport[]) {
  for (const r of reports) {
    if (r.error && r.error !== "SIGNED_OUT") {
      console.warn(`[quota] ${source} ${r.account} -> ${r.error}`, r);
    }
  }
}

export function StatusBar() {
  const [reports,setReports] = createSignal<QuotaReport[]>([]);
  const used = () => setting("usage.showUsed");
  const [busy,setBusy] = createSignal<string|null>(null);
  const [order,setOrder] = createSignal<string[]>(readOrder());
  const [notice,setNotice] = createSignal("");
  let lastLoadAt = 0;
  let lastAllFetch = 0;
  const lastAgentFetch = new Map<string, number>();
  let loading = false;
  let noticeTimer: number | undefined;
  function showNotice(message:string) {
    if (noticeTimer !== undefined) clearTimeout(noticeTimer);
    setNotice(() => message);
    noticeTimer = window.setTimeout(() => {
      setNotice(() => "");
      noticeTimer = undefined;
    }, NOTICE_MS);
  }
  const load = () => {
    const now = Date.now();
    if (loading || (lastLoadAt > 0 && now - lastLoadAt < MIN_POLL_INTERVAL_MS)) return;
    loading = true;
    lastLoadAt = now;
    quotaSnapshot()
      .then(next => {
        // An automatic read leaves the user's refresh free: only the user's own presses wait.
        logQuotaErrors("snapshot", next);
        setReports(() => next);
      })
      .catch(console.error)
      .finally(() => { loading = false; });
  };
  createEffect(
    () => [setting("usage.autoPoll"), setting("usage.activePollMinutes"), setting("usage.idlePollMinutes")] as const,
    ([autoPoll, activeMins, idleMins]) => {
      if (!autoPoll) return;
      return everyWithActivity(
        Math.max(MIN_AUTO_POLL_MINUTES, activeMins) * 60_000,
        Math.max(MIN_AUTO_POLL_MINUTES, idleMins) * 60_000,
        load,
        lastLoadAt,
      );
    },
  );
  // Which accounts are followed changes with the agents: one turned on or off, an account more or less.
  onSettled(() => { void ensureRegistry().catch(console.error); });
  createEffect(() => JSON.stringify(registry()?.agents), () => {
    quotaSnapshot().then(next => setReports(() => next)).catch(console.error);
  });
  function guardCooldown(lastAt:number, now:number) {
    const elapsed = now - lastAt;
    if (elapsed >= MIN_POLL_INTERVAL_MS) return true;
    const waitSec = Math.ceil((MIN_POLL_INTERVAL_MS - elapsed) / 1000);
    showNotice(`잠시 후 다시 시도해 주세요. (${waitSec}초 남음)`);
    return false;
  }
  async function refresh(account:string) {
    if(busy())return;
    const now = Date.now();
    if (!guardCooldown(lastAgentFetch.get(account) ?? 0, now)) return;
    setNotice(() => "");
    setBusy(()=>account);
    lastAgentFetch.set(account, now);
    try{
      const next = await refreshQuota(account);
      if(next){
        logQuotaErrors("refresh", [next]);
        setReports(list=>list.map(r=>r.account===account?next:r));
      }
    }catch(error){console.error(error)}
    setBusy(()=>null);
  }
  async function refreshAll() {
    if(busy())return;
    const now = Date.now();
    if (!guardCooldown(lastAllFetch, now)) return;
    setNotice(() => "");
    setBusy(()=>"*");
    lastLoadAt = now;
    lastAllFetch = now;
    for (const r of reports()) lastAgentFetch.set(r.account, now);
    try{
      const next = await refreshAllQuota();
      logQuotaErrors("refreshAll", next);
      setReports(()=>next);
    }catch(error){console.error(error)}
    setBusy(()=>null);
  }
  function toggleAlert(at:number) {
    toggleResetAlert(at).catch(() => showNotice("초기화 알림을 바꾸지 못했어요. 잠시 뒤 다시 해 주세요."));
  }
  const alerts = () => new Set(shown().flatMap(r => r.windows.map(w => w.resets_at)).filter((at): at is number => resetAsked(at)));
  function reorder(nextOrder:string[]) {
    setOrder(prev => {
      const merged = [...nextOrder, ...prev.filter(id => !nextOrder.includes(id))];
      try { localStorage.setItem(ORDER_KEY, JSON.stringify(merged)); } catch {}
      return merged;
    });
  }
  function choose(next:boolean) {
    changeSetting("usage.showUsed",next).catch(console.error);
  }
  const shown = () => sortReports(reports(), order());
  const open = () => openDialog("quota",()=>buildQuotaDialog({
    reports:shown(), label:accountLabel, used:used(), busy:busy(), alerts:alerts(), notice:notice() || undefined, choose, refresh, refreshAll, toggleAlert, reorder, close:()=>closeDialog("quota"),
  }));
  return (
    <footer class={css.bar}>
      <button class={css.summary} data-tip="사용량 자세히 보기" onClick={open}>
        <For each={shown()} fallback="사용량">{r=>(
          <span class={css.agent}>
            <ProviderIcon provider={accountParts(r.account).agent} name={accountLabel(r.account)} class={css.providerIcon}/>
            <b class={css.compactHide}>{accountLabel(r.account)}</b>
            <span>
              <Show when={!r.error} fallback={r.error?ERRORS[r.error]:""}>
                <Show when={r.windows.length} fallback="조회 전">
                  <For each={r.windows.filter(w=>w.summary)}>{(w,i)=>(
                    <>{i()?" · ":""}<span class={css.compactHide}>{span(w)}{" "}</span><span class={css.level[level(w)]}>{percent(w,used())}%</span></>
                  )}</For>
                </Show>
              </Show>
            </span>
          </span>
        )}</For>
        <Show when={shown().length}><span class={css.compactHide}>{used()?"사용됨":"남음"}</span></Show>
      </button>
    </footer>
  );
}
