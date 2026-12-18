import ListChecks from "@lucide/solid/icons/list-checks";
import X from "@lucide/solid/icons/x";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { saveUsageHistory, usageHistory, type UsageHistory } from "../../../services/usage";
import { ModelPicker } from "../../../shared/components/ModelPicker";
import { ensureRegistry, forget, offers, refreshOptions, registry } from "../../../shared/state/agentRegistry";
import { hosts } from "../state/graph";
import { remember } from "../state/models";
import { shown } from "../state/words";
import { work as w } from "../state/workspaceStore";
import * as css from "./RoleModels.css";

// Notes written on checked models live in the app data folder and are offered again in every project.
const [history, setHistory] = createSignal<UsageHistory>({});
let loaded = false;
function load() {
  if (loaded) return;
  loaded = true;
  usageHistory().then((h) => setHistory(() => h), () => { loaded = false; });
}
function record(key: string, when: string) {
  const current = history();
  const next = remember(current, key, when);
  if (next === current) return;
  setHistory(() => next);
  void saveUsageHistory(next).catch(() => {});
}

const optionsOf = (agent: string) => registry()?.options[agent] ?? [];

/** A model node: the models its role opens on, checked in the model dialog, each with a note on when it suits. */
export function RoleModels() {
  onSettled(() => { load(); void ensureRegistry(); });
  let button!: HTMLButtonElement;
  let open = () => {};
  const entries = () => w.node?.models ?? [];
  const marks = createMemo(() => new Map(entries().map((m) => [m.key, shown(m.when)])), { name: "RoleModels.marks" });
  const host = createMemo(() => {
    const id = w.node ? hosts(w.state.project, w.node.id)[0] : undefined;
    return w.state.project.nodes.find((n) => n.id === id);
  }, { name: "RoleModels.host" });
  /** Until the agents are known, every key counts as offered. */
  const offered = (key: string) => !registry() || offers(key, registry()!.agents, optionsOf);
  return (
    <div class={css.paper}>
      <div class={css.stack}>
        <div class={css.pageInfo} role="group" aria-label="역할 모델">
          <div class={css.titleRow}>
            <input class={css.titleInput} aria-label="노드 이름" placeholder="모델"
              value={shown(w.node?.name)}
              onInput={(e) => w.rename(e.currentTarget.value)} />
            <span class={css.hint}>
              <Show when={host()} fallback="역할 위에 붙이면 그 역할을 열 때 고를 모델이 됩니다.">
                {shown(host()?.name)} 역할을 여는 문서에 들어갈 모델
              </Show>
            </span>
          </div>
          <div>
            <button ref={button} class={css.tool} type="button" onClick={() => open()}>
              <ListChecks aria-hidden="true" />모델 고르기
            </button>
          </div>
        </div>
        <Show when={entries().length} fallback={<p class={css.empty}>체크한 모델이 없습니다.</p>}>
          <ul class={css.list}>
            <For each={entries()} keyed={(m) => m.key}>
              {(m) => (
                <li class={css.entry} data-offered={offered(m().key) ? "true" : "false"}>
                  <span class={css.key} data-tip={offered(m().key) ? undefined : "지금 이 모델을 제공하는 에이전트가 없습니다"}>{m().key}</span>
                  <input class={css.descriptionInput} aria-label={m().key + " 메모"} list={"when-" + m().key}
                    placeholder="언제 쓰면 좋은지" value={shown(m().when)}
                    onInput={(e) => w.modelWhen(m().key, e.currentTarget.value)}
                    onChange={(e) => record(m().key, e.currentTarget.value)} />
                  <datalist id={"when-" + m().key}>
                    <For each={history()[m().key] ?? []}>{(t) => <option value={t} />}</For>
                  </datalist>
                  <button class={css.tool} type="button" aria-label={m().key + " 체크 해제"} onClick={() => w.toggleModel(m().key)}>
                    <X aria-hidden="true" />
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </div>
      <ModelPicker title="역할 모델 고르기" agents={registry()?.agents ?? []} options={optionsOf}
        picked={{ agent: "", model: "", effort: "" }} disabled={false} anchor={() => button}
        bind={(show) => { open = show; }} marks={marks()} toggle={(key) => w.toggleModel(key)}
        remove={(agent, category, value) => void forget(agent, category, value)}
        refresh={(agent) => refreshOptions(agent)} />
    </div>
  );
}
