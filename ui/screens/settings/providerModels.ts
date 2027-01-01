import { createSignal } from "solid-js";
import { closeDialog } from "../../shared/interactions/dialog";
import type { ProviderModels } from "../../shared/interactions/dialogs";
import { ago } from "../../shared/ago";
import { refreshCatalog } from "../../services/agents";
import {
  addProvider,
  askModel,
  catalog,
  forget,
  installAgent,
  installOf,
  optionOf,
  refreshOptions,
  registry,
  removeProvider,
} from "../../shared/state/agentRegistry";

const PROBLEMS: Record<string, string> = {
  unknown: "추가할 수 있는 프로바이더가 아니에요. 이름을 확인해 주세요.",
  registry: "프로바이더 목록을 받지 못했어요. 인터넷 연결을 확인한 뒤 다시 해 주세요.",
  choice: "이미 있는 프로바이더예요.",
  missing: "이 프로바이더는 설치되어 있지 않아요.",
  terminal: "설치할 터미널 탭을 열지 못했어요. 워크스페이스를 하나 연 뒤 다시 해 주세요.",
  install_failed: "설치 명령이 실패했거나 도중에 끝났어요. 터미널 탭에서 오류를 확인한 뒤 다시 해 주세요.",
  install: "설치 명령은 끝났지만 프로그램을 찾지 못했어요. 터미널 탭에서 결과를 보고, 설치됐으면 앱을 다시 켜 주세요.",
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

/** The settings window opens on the list. */
export const resetProviderModels = () => setOpen(() => null);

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
  return {
    list: (known?.agents ?? []).map((a) => ({
      key: a.key,
      name: a.name,
      installed: a.installed,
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
    })),
    addable: catalog()?.addable ?? [],
    reloading: reloading(),
    reload: () => run(async () => {
      setReloading(() => true);
      try { await refreshCatalog(); } finally { setReloading(() => false); }
    }),
    open: open(),
    refreshing: refreshing(),
    asking: asking(),
    select: (agent) => { fail(""); setOpen(() => agent); },
    refresh: (agent) => run(() => refresh(agent)),
    install: (agent) => {
      const terminal = installOf(agent);
      if (terminal) { closeDialog("settings"); terminal(); return; }
      const command = known?.agents.find((a) => a.key === agent)?.install;
      if (command) run(() => installAgent(agent, command));
    },
    add: (name) => run(async () => {
      const added = await addProvider(name);
      if (!added) return;
      setOpen(() => added.key);
      if (added.installed) await refresh(added.key);
    }),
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
