import { Dropdown } from "../../../shared/components/Dropdown";
import { ReportSettings } from "./ReportSettings";
import { PropertyField } from "./PropertyField";
import { For, Show, createMemo } from "solid-js";
import { work as w } from "../state/workspaceStore";
import { grow, muted } from "../Workspace.css";
import * as css from "./Inspector.css";

export function Routing() {
  const skills = createMemo(
    () => w.state.project.nodes.filter((n) => ["Shared","Skill","SharedSkill"].includes(n.kind)),
    { name: "Routing.skills" },
  );
  const target = createMemo(
    () => w.state.project.nodes.find((n) => n.id === w.edge?.to),
    { name: "Routing.target" },
  );
  const rolePair = () => w.node?.kind === "Role" && target()?.kind === "Role";
  return (
    <div class={css.section}>
      <strong>
        {w.node?.name} → {target()?.name}
      </strong>
      <div class={css.row}>
        <button
          aria-pressed={w.edge?.reference ? "true" : "false"}
          onClick={() => w.connection({ reference: !w.edge?.reference })}
        >
          문서 참조
        </button>
        <button
          aria-pressed={w.edge?.communicate ? "true" : "false"}
          onClick={() => w.connection({ communicate: !w.edge?.communicate })}
        >
          양방향 통신
        </button>
      </div>
      <Show when={!w.edge?.reference && !w.edge?.communicate}>
        <span class={muted}>
          두 설정이 모두 꺼져 있어 결과에 포함되지 않습니다.
        </span>
      </Show>
      <Show when={w.edge?.communicate}>
        <Show when={w.edge?.id} keyed>{(_edgeId) =>
          <div class={css.edgeFields}>
            <PropertyField owner={w.edge?.from ?? ""} kind="DelegateLang"
              hint={w.node?.name+" → "+target()?.name} fallback={w.edge?.request}
              onChange={value => {
                if (rolePair() || w.node?.stack.some(i => i.kind === "DelegateLang"))
                  w.setProperty(w.edge!.from,"DelegateLang",value);
                else w.connection({request:value});
              }}/>
            <PropertyField owner={w.edge?.to ?? ""} kind="ReportLang"
              hint={target()?.name+" → "+w.node?.name} fallback={w.edge?.response}
              onChange={value => {
                if (rolePair() || target()?.stack.some(i => i.kind === "ReportLang"))
                  w.setProperty(w.edge!.to,"ReportLang",value);
                else w.connection({response:value});
              }}/>
            <Show when={rolePair()}>
              <PropertyField owner={w.edge?.from ?? ""} kind="Thinking" hint={w.node?.name}/>
              <PropertyField owner={w.edge?.to ?? ""} kind="Thinking" hint={target()?.name}/>
              <ReportSettings owner={w.edge?.to ?? ""} hint={target()?.name}/>
            </Show>
          </div>}
        </Show>
        <div class={css.row}>
          <strong class={grow}>메시지</strong>
          <button onClick={() => w.addMessage("request")}>＋ 요청</button>
          <button onClick={() => w.addMessage("response")}>＋ 응답</button>
        </div>
        <For each={w.edge?.messages ?? []} keyed={(m) => m.id}>
          {(m) => (
            <div class={css.item}>
              <div class={css.row}>
                <Dropdown
                  class={grow}
                  aria-label="메시지 방향"
                  onChange={(e) =>
                    w.message(m().id, {
                      direction:
                        e.currentTarget.value === "request"
                          ? "request"
                          : "response",
                    })
                  }
                >
                  <option
                    selected={m().direction === "request"}
                    value="request"
                  >
                    요청 · {w.node?.name} → {target()?.name}
                  </option>
                  <option
                    selected={m().direction === "response"}
                    value="response"
                  >
                    응답 · {target()?.name} → {w.node?.name}
                  </option>
                </Dropdown>
                <button
                  aria-label="메시지 삭제"
                  onClick={() => w.message(m().id)}
                >
                  ×
                </button>
              </div>
              <div class={css.row}>
                <Dropdown class={grow} aria-label="메시지 종류" onChange={e => {
                  const [kind, tag] = e.currentTarget.value.split("|");
                  w.message(m().id, {kind,tag});
                }}>
                  <For each={["Delegation|[TASK]","Answer|[ANSWER]","Question|[ASK]","Report|[DONE]","Short report|[DONE:INLINE]"]}>
                    {pair => <option selected={pair === m().kind+"|"+m().tag} value={pair}>{pair.replace("|"," · ")}</option>}
                  </For>
                </Dropdown>
              </div>
              <Dropdown
                aria-label="관련 스킬"
                onChange={(e) =>
                  w.message(m().id, {
                    skill: e.currentTarget.value || undefined,
                  })
                }
              >
                <option value="" selected={!m().skill}>
                  관련 스킬 없음
                </option>
                <For each={skills()}>
                  {(n) => (
                    <option value={n.id} selected={m().skill === n.id}>
                      {n.name} · {n.path}
                    </option>
                  )}
                </For>
              </Dropdown>
            </div>
          )}
        </For>
      </Show>
      <button onClick={() => w.pick(w.state.session.document)}>
        출발 노드 속성
      </button>
    </div>
  );
}
