import { formatOf, formats, kindLabel, type Format } from "../state/graph";
import { languages } from "../state/blocks";
import { inspectFiles } from "../../../services/external";
import { createSignal, createEffect, For, Show } from "solid-js";
import { work as w } from "../state/workspaceStore";
import { bar, grow, muted } from "../Workspace.css";
import { Routing } from "./Routing";
import { Models } from "./Models";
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
                <Show when={item().kind === "Thinking"} fallback={
                  <textarea aria-label="사용자 문장" value={item().value}
                    onInput={e => w.change(item().id,e.currentTarget.value)}/>
                }>
                  <select aria-label="사고 언어" onChange={e => w.change(item().id,e.currentTarget.value)}>
                    <For each={languages}>{lang => <option selected={lang === item().value}>{lang}</option>}</For>
                  </select>
                </Show>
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
              <Show when={p.scripts.find(s => s.id === item().value)?.actions?.length}>
                <select aria-label="스크립트 기능" onChange={e => w.chooseAction(item().id,e.currentTarget.value)}>
                  <option value="" selected={!item().action}>파일만 참조</option>
                  <For each={p.scripts.find(s => s.id === item().value)?.actions}>
                    {a => <option value={a.id} selected={item().action === a.id}>{a.name}</option>}
                  </For>
                </select>
              </Show>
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
        <strong>{w.edge ? "방향 연결" : "노드 속성"}</strong>
        <Show when={!w.edge && w.node} fallback={<span class={grow} />}>
          <span class={muted}>{kindLabel(w.node?.kind ?? "Role")}</span>
          <input class={[grow, css.title]} aria-label="노드 이름" title="클릭해서 이름 수정 · 비우면 문서 첫 줄"
            value={w.node?.name ?? ""}
            onChange={e => w.rename(e.currentTarget.value)}
            onKeyDown={e => {
              if (e.isComposing) return;
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") { e.currentTarget.value = w.node?.name ?? ""; e.currentTarget.blur(); }
            }}/>
          <Show when={w.node?.kind !== "Model"}>
            <select class={css.format} aria-label="문서 형식" onChange={e => w.format(e.currentTarget.value as Format)}>
              <For each={formats}>{f => <option value={f} selected={formatOf(w.node?.path ?? "") === f}>{f}</option>}</For>
            </select>
          </Show>
        </Show>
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
                <span class={muted}>{w.node?.path}</span>
                <Show when={w.node?.kind === "Agent"}>
                  <label>모델
                    <select onChange={e => w.patch({model:e.currentTarget.value})}>
                      <For each={["gpt-6.2-sol","claude-opus-5-5","gemini-4-neon","gemini-4-hydrogen","gemini-4-carbon"]}>
                        {model => <option selected={model === w.node?.model}>{model}</option>}
                      </For>
                    </select>
                  </label>
                </Show>
              </div>
              <Show when={w.node?.kind === "Model"} fallback={<Stack />}><Models /></Show>
            </>
          }
        >
          <Routing />
        </Show>
      </Show>
      <div class={css.section}>
        <div class={css.row}>
          <strong class={grow}>스크립트 · 참조</strong>
          <button onClick={() => w.register()}>＋ 사용자 스크립트</button>
        </div>
        <For each={p.scripts} keyed={(s) => s.id}>
          {(s) => (
            <div class={css.item}>
              <div class={css.row}>
                <span class={muted}>{s().reference ? "참조" : "스크립트"} · {s().id}</span>
                <Show when={s().body !== undefined} fallback={<span class={grow} title={s().path}>{s().path}</span>}>
                  <input class={grow} aria-label="스크립트 출력 경로" value={s().path} onInput={e => w.script(s().id,e.currentTarget.value)}/>
                </Show>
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

              </Show>
              <Show when={!s().reference}>
                <For each={s().actions ?? []} keyed={a => a.id}>
                  {a => <div class={css.action}>
                    <label>기능 이름<input value={a().name} onInput={e => w.updateAction(s().id,a().id,{name:e.currentTarget.value})}/></label>
                    <label>하위 명령 (선택)<input placeholder="build" value={a().command ?? ""} onInput={e => w.updateAction(s().id,a().id,{command:e.currentTarget.value})}/></label>
                    <label>플래그<input placeholder="--format json" value={a().flags} onInput={e => w.updateAction(s().id,a().id,{flags:e.currentTarget.value})}/></label>
                    <label>인자<input placeholder="input.md" value={a().args} onInput={e => w.updateAction(s().id,a().id,{args:e.currentTarget.value})}/></label>
                    <div class={css.row}>
                      <button disabled={!w.node || !!w.edge || w.node.stack.some(i => i.action === a().id)}
                        onClick={() => w.bindAction(s().id,a().id)}>＋ 선택 노드에 추가</button>
                      <button title="모든 노드에서 기능 삭제" onClick={() => w.updateAction(s().id,a().id)}>기능 삭제</button>
                    </div>
                  </div>}
                </For>
                <button onClick={() => w.addAction(s().id)}>＋ 기능 정의</button>
              </Show>
            </div>
          )}
        </For>
        <span class={muted}>
          등록을 삭제하면 모든 노드의 해당 항목도 삭제됩니다.
        </span>
      </div>
    </>
  );
}
