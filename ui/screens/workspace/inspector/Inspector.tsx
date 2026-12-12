import { inspectFiles } from "../../../services/external";
import { createSignal, createEffect, For, Show } from "solid-js";
import { work as w } from "../state/workspaceStore";
import { bar, grow, muted } from "../Workspace.css";
import { Routing } from "./Routing";
import * as css from "./Inspector.css";

const p = w.state.project;
function PathStatus(props: { path: string }) {
  const [status, setStatus] = createSignal("");
  const [check, refresh] = createSignal(0);
  createEffect(() => [props.path, check()] as const, ([path]) => {
    let active = true;
    setStatus(() => "확인 중…");
    const timer = setTimeout(async () => {
      try {
        const [file] = await inspectFiles([path]);
        if (active) setStatus(() => file?.exists ? "파일 확인됨" : "파일 없음 · 절대 경로 확인");
      } catch {
        if (active) setStatus(() => "확인 실패");
      }
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  });
  return (
    <>
      <span class={[grow, muted]} role="status">{status()}</span>
      <button onClick={() => refresh((n) => n + 1)}>재확인</button>
    </>
  );
}

function Stack() {
  return (
    <div class={css.section}>
      <strong>기능 스택</strong>
      <For each={w.node?.stack ?? []} keyed={(i) => i.id}>
        {(item, index) => (
          <div class={css.item}>
            <div class={css.row}>
              <span class={grow}>
                {item().kind === "Thinking" ? "Thinking Lang"
                  : item().kind === "Script" && p.scripts.find((s) => s.id === item().value)?.reference
                    ? "Reference" : item().kind}
              </span>
              <button
                aria-label="위로"
                disabled={index() === 0}
                onClick={() => w.move(index(), -1)}
              >
                ↑
              </button>
              <button
                aria-label="아래로"
                disabled={index() + 1 === (w.node?.stack.length ?? 0)}
                onClick={() => w.move(index(), 1)}
              >
                ↓
              </button>
              <button
                aria-label="항목 삭제"
                onClick={() => w.change(item().id)}
              >
                ×
              </button>
            </div>
            <Show
              when={item().kind === "Script"}
              fallback={
                <input
                  aria-label="항목 내용"
                  value={item().value}
                  onInput={(e) => w.change(item().id, e.currentTarget.value)}
                />
              }
            >
              <select
                aria-label="공용 파일 선택"
                onChange={(e) => w.change(item().id, e.currentTarget.value)}
              >
                <For each={p.scripts}>
                  {(s) => (
                    <option value={s.id} selected={s.id === item().value}>
                      {s.reference ? "참조" : "스크립트"} · {s.path} · {s.id}
                    </option>
                  )}
                </For>
              </select>
            </Show>
          </div>
        )}
      </For>
      <div class={css.row}>
        <button onClick={() => w.append("Thinking")}>+ Thinking Lang</button>
        <button disabled={!p.scripts.length} onClick={() => w.append("Script")}>
          + 공용 파일
        </button>
        <button onClick={() => w.append("Rule")}>+ Rule</button>
      </div>
    </div>
  );
}
export function Inspector() {
  return (
    <>
      <div class={bar}>
        <strong class={grow}>
          {w.edge ? "방향 연결" : "노드 속성"}　{" "}
          <span class={muted}>{w.edge ? "" : w.node?.kind}</span>
        </strong>
        <button
          class={css.danger}
          disabled={!w.node}
          onClick={() => w.remove()}
        >
          {w.edge ? "연결 삭제" : "노드 삭제"}
        </button>
      </div>
      <Show
        when={w.node}
        fallback={<div class={css.section}>상단에서 노드를 추가하세요.</div>}
      >
        <Show
          when={w.edge}
          fallback={
            <>
              <div class={css.section}>
                <label>
                  이름
                  <input
                    value={w.node?.name ?? ""}
                    onInput={(e) => w.patch({ name: e.currentTarget.value })}
                  />
                </label>
                <label>
                  출력 경로
                  <input
                    value={w.node?.path ?? ""}
                    onInput={(e) => w.patch({ path: e.currentTarget.value })}
                  />
                </label>
                <Show when={w.node?.kind === "Role"}>
                  <label>
                    역할 키
                    <input
                      placeholder="비워 두면 이름 사용"
                      value={w.node?.key ?? ""}
                      onInput={(e) => w.patch({ key: e.currentTarget.value })}
                    />
                  </label>
                </Show>
                <Show when={w.node?.kind === "Entry"}>
                  <label>
                    문서 형식
                    <select
                      onChange={(e) =>
                        w.patch({ yaml: e.currentTarget.value === "yaml" })
                      }
                    >
                      <option value="yaml" selected={!!w.node?.yaml}>
                        YAML
                      </option>
                      <option value="markdown" selected={!w.node?.yaml}>
                        Markdown
                      </option>
                    </select>
                  </label>
                </Show>
                <label>
                  설명
                  <input
                    value={w.node?.description ?? ""}
                    onInput={(e) =>
                      w.patch({ description: e.currentTarget.value })
                    }
                  />
                </label>
                <Show when={w.node?.kind === "Agent"}>
                  <label>
                    모델 ID
                    <input
                      value={w.node?.model ?? ""}
                      onInput={(e) => w.patch({ model: e.currentTarget.value })}
                    />
                  </label>
                </Show>
              </div>
              <Stack />
            </>
          }
        >
          <Routing />
        </Show>
      </Show>
      <div class={css.section}>
        <div class={css.row}>
          <strong class={grow}>공용 파일</strong>
          <button onClick={() => w.register()}>＋ 스크립트</button>
        </div>
        <For each={p.scripts} keyed={(s) => s.id}>
          {(s) => (
            <div class={css.item}>
              <div class={css.row}>
                <span class={muted}>{s().reference ? "참조" : "스크립트"} · {s().id}</span>
                <input
                  class={grow}
                  id={"script-" + s().id}
                  placeholder={
                    s().body === undefined ? "외부 참조 경로" : "출력 상대 경로"
                  }
                  aria-label="공용 파일 경로"
                  value={s().path}
                  onInput={(e) => w.script(s().id, e.currentTarget.value)}
                />
                <button
                  aria-label="공용 등록 삭제"
                  onClick={() => w.script(s().id)}
                >
                  ×
                </button>
              </div>
              <Show
                when={s().body !== undefined}
                fallback={
                  <div class={css.row}>
                    <PathStatus path={s().path} />
                    <Show when={!s().reference}>
                    <button onClick={() => w.scriptBody(s().id, "")}>
                      본문 추가
                    </button>
                    </Show>
                  </div>
                }
              >
                <textarea
                  aria-label="공용 스크립트 본문"
                  class={css.script}
                  spellcheck={false}
                  value={s().body ?? ""}
                  onInput={(e) => w.scriptBody(s().id, e.currentTarget.value)}
                />
                <div class={css.row}>
                  <span class={[grow, muted]}>프로젝트에 포함</span>
                  <button onClick={() => w.scriptBody(s().id)}>
                    본문 삭제
                  </button>
                </div>
              </Show>
            </div>
          )}
        </For>
        <span class={muted}>
          등록을 삭제하면 모든 노드의 해당 항목도 삭제됩니다.
        </span>
      </div>
      <div class={css.section}>
        <strong>연결 목록</strong>
        <For each={p.edges}>
          {(e) => (
            <button
              aria-pressed={e.id === w.state.session.edge ? "true" : "false"}
              onClick={() => w.selectEdge(e)}
            >
              {p.nodes.find((n) => n.id === e.from)?.name} →{" "}
              {p.nodes.find((n) => n.id === e.to)?.name}
              {" · "}
              {e.reference
                ? e.communicate
                  ? "참조 및 통신"
                  : "참조"
                : e.communicate
                  ? "통신"
                  : "꺼짐"}
            </button>
          )}
        </For>
      </div>
    </>
  );
}
