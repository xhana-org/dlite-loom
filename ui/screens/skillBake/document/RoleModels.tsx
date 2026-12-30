import ListChecks from "@lucide/solid/icons/list-checks";
import X from "@lucide/solid/icons/x";
import { For, onSettled, Show } from "solid-js";
import { ModelPicker } from "../../../shared/components/ModelPicker";
import { ensureRegistry, readModelKeys, refreshOptions, registry } from "../../../shared/state/agentRegistry";
import { hostOf, idOf } from "../state/graph";
import { work as w } from "../state/workspaceStore";
import { DocumentPage, MetaField } from "./DocumentPage";
import * as css from "./RoleModels.css";

const optionsOf = (agent: string) => registry()?.options[agent] ?? [];

/** Model preferences: the models pointed out when the user picks one for the role, checked in the model dialog, in the
 * order checked. Agents of the roles joined to it are told them. Off any role, they keep their place. */
export function RoleModels() {
  onSettled(() => { void ensureRegistry(); });
  let button!: HTMLButtonElement;
  let open = () => {};
  const prefs = () => w.node?.kind === "Model" ? w.node.list.modelPref : [];
  const keys = () => prefs().map((pref) => pref.key);
  /** The role they belong to, when they are on one. */
  const host = () => { const role = w.node && hostOf(w.state.preset, w.node.path); return role && idOf(role); };
  const read = readModelKeys(keys);
  /** Until agent_session has read the key, it counts as offered. */
  const offered = (key: string) => read().get(key)?.offered ?? true;
  return (
    <>
      <DocumentPage
        readPath={w.node?.path ?? ""}
        controls={
          <button ref={button} class={css.barAction} type="button" onClick={() => open()}>
            <ListChecks aria-hidden="true" />모델 고르기
          </button>
        }
        info={
          <MetaField
            label="역할 모델"
            hint={host()
              ? `${host()} 역할을 열 때 쓸 모델과 상황별 기준 (1개면 자동 선택, 2개 이상이면 AI가 추천·질문)`
              : "역할 위에 붙이면 그 역할의 모델을 고를 때 먼저 보입니다."}
          >
            <span class={css.titleText}>{host() ? `${host()} · models` : idOf(w.node?.path ?? "")}</span>
          </MetaField>
        }
      >
        <Show when={prefs().length} fallback={<p class={css.empty}>체크한 모델이 없습니다. 상단의 ‘모델 고르기’로 추가하세요.</p>}>
          <ul class={css.list}>
            <For each={prefs()} keyed={(pref) => pref.key}>
              {(pref) => (
                <li class={css.entry} data-offered={offered(pref().key) ? "true" : "false"}>
                  <span class={css.key} data-tip={offered(pref().key) ? undefined : "지금 이 모델을 제공하는 에이전트가 없습니다"}>{pref().key}</span>
                  <button class={css.tool} type="button" aria-label={pref().key + " 체크 해제"} onClick={() => w.toggleModel(pref().key)}>
                    <X aria-hidden="true" />
                  </button>
                  <input class={css.note} type="text" aria-label={pref().key + " 사용 기준"}
                    placeholder="이 모델을 쓸 상황 (예: 아키텍처 설계, 단순 버그 수정…)"
                    value={pref().note ?? ""}
                    onInput={(e) => w.noteModel(pref().key, e.currentTarget.value)} />
                </li>
              )}
            </For>
          </ul>
        </Show>
      </DocumentPage>
      <ModelPicker title="역할 모델 고르기" agents={registry()?.agents ?? []} options={optionsOf}
        picked={{ agent: "", model: "", effort: "" }} disabled={false} anchor={() => button}
        bind={(show) => { open = show; }} marks={keys()} toggle={(key) => w.toggleModel(key)}
        refresh={(agent) => refreshOptions(agent)} />
    </>
  );
}
