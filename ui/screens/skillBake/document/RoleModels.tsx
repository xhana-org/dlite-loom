import ListChecks from "@lucide/solid/icons/list-checks";
import X from "@lucide/solid/icons/x";
import { createMemo, For, onSettled, Show } from "solid-js";
import { ModelPicker } from "../../../shared/components/ModelPicker";
import { ensureRegistry, forget, readModelKeys, refreshOptions, registry } from "../../../shared/state/agentRegistry";
import { idOf } from "../state/graph";
import { shown } from "../state/words";
import type { Words } from "../../../services/bake";
import { work as w } from "../state/workspaceStore";
import * as css from "./RoleModels.css";

const optionsOf = (agent: string) => registry()?.options[agent] ?? [];

/** Model preferences: the models a role opens on, checked in the model dialog, each with a note on when it suits, in
 * the order checked. Off any role, they keep their place and no seat reads them. */
export function RoleModels() {
  onSettled(() => { void ensureRegistry(); });
  let button!: HTMLButtonElement;
  let open = () => {};
  const entries = () => Object.entries((w.node?.node as { modelPreferences?: Record<string, Words> } | undefined)?.modelPreferences ?? {})
    .map(([key, when]) => ({ key, when }));
  const marks = createMemo(() => new Map(entries().map((m) => [m.key, shown(m.when)])), { name: "RoleModels.marks" });
  /** The role they belong to, when they are on one. */
  const host = () => w.node?.path.startsWith("roles.") ? idOf(w.node.path.slice(0, w.node.path.lastIndexOf("."))) : undefined;
  const read = readModelKeys(() => entries().map((m) => m.key));
  /** Until agent_session has read the key, it counts as offered. */
  const offered = (key: string) => read().get(key)?.offered ?? true;
  return (
    <div class={css.paper}>
      <div class={css.stack}>
        <div class={css.pageInfo} role="group" aria-label="역할 모델">
          <div class={css.titleRow}>
            <span class={css.titleInput}>{w.node?.path ?? ""}</span>
            <span class={css.hint}>
              <Show when={host()} fallback="역할 위에 붙이면 그 역할을 열 때 고를 모델이 됩니다.">
                {host()} 역할을 열 때 고를 모델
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
                  <input class={css.descriptionInput} aria-label={m().key + " 메모"}
                    placeholder="언제 쓰면 좋은지" value={shown(m().when)}
                    onInput={(e) => w.modelWhen(m().key, e.currentTarget.value)} />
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
