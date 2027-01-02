import { createSignal } from "solid-js";
import { closeDialog } from "../../shared/interactions/dialog";
import type { ProviderModels } from "../../shared/interactions/dialogs";
import { ago } from "../../shared/ago";
import { refreshCatalog } from "../../services/agents";
import {
  addProvider,
  askModel,
  catalog,
  changeAgent,
  forget,
  installAgent,
  installNeed,
  installOf,
  optionOf,
  refreshOptions,
  registry,
  removeProvider,
  signInProvider,
} from "../../shared/state/agentRegistry";

/** Why `acp.json` could not be changed: it is not as the app last read it. */
const UNREAD = "데스크톱에서 acp.json을 확인하고 ‘다시 읽기’를 누른 뒤 변경해 주세요.";
export const ACP_UNREAD: Record<string, string> = { RELOAD: UNREAD, FORMAT: UNREAD, READ: UNREAD };

const PROBLEMS: Record<string, string> = {
  ...ACP_UNREAD,
  unknown: "목록에서 찾지 못했어요. 프로바이더 목록을 새로고침한 뒤 다시 해 주세요.",
  program: "이 명령의 프로그램을 이 컴퓨터에서 찾지 못했어요. 명령을 확인하거나 먼저 설치해 주세요.",
  no_sign_in: "앱에서 로그인할 수 없는 프로바이더예요. 그 프로그램에서 직접 로그인한 뒤 모델 목록을 새로고침해 주세요.",
  sign_in: "로그인이 끝나지 않았어요. 다시 해 주세요.",
  registry: "프로바이더 목록을 받지 못했어요. 인터넷 연결을 확인한 뒤 다시 해 주세요.",
  choice: "이미 있는 프로바이더예요.",
  missing: "이 프로바이더는 설치되어 있지 않아요.",
  terminal: "설치할 터미널 탭을 열지 못했어요. 워크스페이스를 하나 연 뒤 다시 해 주세요.",
  install_failed: "설치 명령이 실패했거나 도중에 끝났어요. 터미널 탭에서 오류를 확인한 뒤 다시 해 주세요.",
  install: "설치 명령은 끝났지만 프로그램을 찾지 못했어요. 터미널 탭에서 결과를 보고, 설치됐으면 프로바이더 목록을 새로고침해 주세요.",
};
/** Why a step failed: a code of ours, or what the agent said (an `AgentProblem`). */
function reason(e: unknown) {
  const said = typeof e === "object" && e ? Object.values(e).find((v) => typeof v === "string") : e;
  return PROBLEMS[String(said)] ?? (typeof said === "string" && said ? said : "하지 못했어요. 잠시 뒤 다시 해 주세요.");
}

const [open, setOpen] = createSignal<string | null>(null);
const [reloading, setReloading] = createSignal(false);
const [refreshing, setRefreshing] = createSignal<string | null>(null);
const [asking, setAsking] = createSignal<string | null>(null);
const [query, setQuery] = createSignal("");
const [more, setMore] = createSignal(false);
/** What the user has providers doing now, by key. */
const [busy, setBusy] = createSignal<Readonly<Record<string, "connect" | "sign_in">>>({});

/** The settings window opens on the list. */
export function resetProviderModels() {
  setOpen(() => null);
  setQuery(() => "");
  setMore(() => false);
}

/** The agents tab's providers and models, read from the registry; `fail` says why a step did not happen,
 * and `allowed` says (through `fail`) when this device may not change them. */
export function providerModels(fail: (text: string) => void, allowed: () => boolean): ProviderModels {
  const known = registry();
  const now = Date.now();
  /** Does a change the user asked for, once allowed, and says why when it fails. */
  const run = (act: () => Promise<unknown>) => {
    fail("");
    if (!allowed()) return;
    act().catch((e) => fail(reason(e)));
  };
  const refresh = async (agent: string) => {
    if (refreshing()) return;
    setRefreshing(() => agent);
    try { await refreshOptions(agent); } finally { setRefreshing(() => null); }
  };
  const during = async (agent: string, what: "connect" | "sign_in", act: () => Promise<unknown>) => {
    if (busy()[agent]) return;
    setBusy((all) => ({ ...all, [agent]: what }));
    try { await act(); } finally { setBusy(({ [agent]: _, ...rest }) => rest); }
  };
  const openPage = (url: string | undefined | null) => { if (url) window.open(url, "_blank", "noopener,noreferrer"); };
  const added = (known?.agents ?? []).map((a) => ({
      key: a.key,
      name: a.name,
      connected: a.on,
      installed: a.installed,
      here: !a.on && a.installed,
      page: null,
      need: known?.needs[a.key] ?? null,
      trouble: known?.troubles[a.key] ?? null,
      signIns: a.login ? [] : known?.sign_ins[a.key] ?? [],
      busy: busy()[a.key] ?? null,
      install: a.install,
      updates: a.updates,
      updated: a.updated ? ago(a.updated, now) : null,
      installing: !!installOf(a.key),
      custom: a.custom,
      models: (optionOf(known?.options[a.key] ?? [], "model")?.choices ?? []).map((c) => ({
        value: c.value,
        name: c.name,
        description: c.description,
        custom: !!c.custom,
      })),
    }));
  const listed = (catalog()?.listed ?? []).filter((a) => added.every((b) => b.key !== a.key)).map((a) => ({
    ...a, connected: false, installed: false, trouble: null, signIns: [], busy: busy()[a.key] ?? null,
    install: null, updates: false, updated: null, installing: !!installOf(a.key), custom: false, models: [],
  }));
  const entry = (agent: string) => [...added, ...listed].find((a) => a.key === agent);
  return {
    list: known ? [...added, ...listed] : [],
    query: query(),
    find: (text) => { fail(""); setQuery(() => text); },
    more: more(),
    setMore: (next) => setMore(() => next),
    reloading: reloading(),
    reload: () => run(async () => {
      setReloading(() => true);
      try { await refreshCatalog(); } finally { setReloading(() => false); }
    }),
    open: open(),
    refreshing: refreshing(),
    asking: asking(),
    select: (agent) => { fail(""); setQuery(() => ""); setOpen(() => agent); },
    refresh: (agent) => run(() => refresh(agent)),
    install: (agent) => {
      const terminal = installOf(agent);
      if (terminal) { closeDialog("settings"); terminal(); return; }
      const command = known?.agents.find((a) => a.key === agent)?.install;
      if (command) run(() => installAgent(agent, command));
    },
    installNeed: (agent) => {
      const need = entry(agent)?.need;
      if (need?.line) { const { line } = need; run(() => installNeed(agent, line)); } else openPage(need?.page);
    },
    connect: (agent) => run(() => during(agent, "connect", async () => {
      if (added.every((a) => a.key !== agent)) await addProvider({ listed: agent });
      else if (!entry(agent)?.connected) await changeAgent(agent, { enabled: true });
      await refreshOptions(agent);
    })),
    disconnect: (agent) => run(() => changeAgent(agent, { enabled: false })),
    connectLine: (line) => run(async () => {
      const key = await addProvider({ line });
      setQuery(() => "");
      await during(key, "connect", () => refreshOptions(key));
    }),
    signIn: (agent, way) => run(() => during(agent, "sign_in", () => signInProvider(agent, way))),
    openPage: (agent) => openPage(entry(agent)?.page),
    remove: (agent) => run(async () => {
      await removeProvider(agent);
      if (open() === agent) setOpen(() => null);
    }),
    addModel: (agent, id) => run(async () => {
      setAsking(() => id);
      try {
        await askModel(agent, id);
      } finally { setAsking(() => null); }
    }),
    forget: (agent, model) => run(async () => {
      const option = optionOf(registry()?.options[agent] ?? [], "model");
      if (option) await forget(agent, option.id, model);
    }),
  };
}
