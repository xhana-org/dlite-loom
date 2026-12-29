import ListChecks from "@lucide/solid/icons/list-checks";
import X from "@lucide/solid/icons/x";
import { For, onSettled, Show } from "solid-js";
import { ModelPicker } from "../../../shared/components/ModelPicker";
import { ensureRegistry, readModelKeys, refreshOptions, registry } from "../../../shared/state/agentRegistry";
import { hostOf, idOf } from "../state/graph";
import { work as w } from "../state/workspaceStore";
import * as css from "./RoleModels.css";

const optionsOf = (agent: string) => registry()?.options[agent] ?? [];

/** Model preferences: the models pointed out when the user picks one for the role, checked in the model dialog, in the
 * order checked. Agents of the roles joined to it are told them. Off any role, they keep their place. */
export function RoleModels() {
  onSettled(() => { void ensureRegistry(); });
  let button!: HTMLButtonElement;
  let open = () => {};
  const keys = () => w.node?.kind === "Model" ? w.node.list.modelPreferences : [];
  /** The role they belong to, when they are on one. */
  const host = () => { const role = w.node && hostOf(w.state.preset, w.node.path); return role && idOf(role); };
  const read = readModelKeys(keys);
  /** Until agent_session has read the key, it counts as offered. */
  const offered = (key: string) => read().get(key)?.offered ?? true;
  return (
    <div class={css.paper}>
      <div class={css.stack}>
        <div class={css.pageInfo} role="group" aria-label="역할 모델">
          <div class={css.titleRow}>
            <span class={css.titleInput}>{w.node?.path ?? ""}</span>
            <span class={css.hint}>
              <Show when={host()} fallback="역할 위에 붙이면 그 역할의 모델을 고를 때 먼저 보입니다.">
                {host()} 역할의 모델을 고를 때 먼저 보일 모델
              </Show>
            </span>
          </div>
          <div>
            <button ref={button} class={css.tool} type="button" onClick={() => open()}>
              <ListChecks aria-hidden="true" />모델 고르기
            </button>
          </div>
        </div>
        <Show when={keys().length} fallback={<p class={css.empty}>체크한 모델이 없습니다.</p>}>
          <ul class={css.list}>
            <For each={keys()} keyed={(key) => key}>
              {(key) => (
                <li class={css.entry} data-offered={offered(key()) ? "true" : "false"}>
                  <span class={css.key} data-tip={offered(key()) ? undefined : "지금 이 모델을 제공하는 에이전트가 없습니다"}>{key()}</span>
                  <button class={css.tool} type="button" aria-label={key() + " 체크 해제"} onClick={() => w.toggleModel(key())}>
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
        bind={(show) => { open = show; }} marks={keys()} toggle={(key) => w.toggleModel(key)}
        refresh={(agent) => refreshOptions(agent)} />
    </div>
  );
}
