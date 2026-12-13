import { createSignal, createEffect, For, Show } from "solid-js";
import { inspectFiles, importScript, pickScript, runScript, native } from "../../../services/external";
import { work as w } from "../state/workspaceStore";
import { grow, muted } from "../Workspace.css";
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

function ScriptChoice(props:{script:string; action?:string}) {
  const selected = () => w.node?.stack.some(i =>
    i.kind === "Script" && i.value === props.script && i.action === props.action);
  return <Show when={w.node && !w.edge}>
    <label class={css.row}>
      <input type="checkbox" checked={!!selected()}
        onChange={e => w.selectScript(props.script,props.action,e.currentTarget.checked)}/>
      {props.action ? "기능 선택" : "파일 선택"}
    </label>
  </Show>;
}

export function Scripts() {
  const [message, report] = createSignal("");
  const [busy, running] = createSignal(false);
  async function load() {
    const generation = w.state.generation, target = w.node?.id;
    try {
      const path = await pickScript();
      if (!path) return;
      const files = await inspectFiles([path],p.scripts.map(s => [s.id,s.path]));
      if (w.state.generation !== generation || target !== w.node?.id) return;
      const ids = w.registerFiles(files);
      if (target && w.node?.kind === "Script") w.attachFiles(ids,target);
    } catch { report("스크립트를 가져올 수 없습니다."); }
  }
  async function embed(id:string, source:string) {
    const generation = w.state.generation;
    report("배포할 원본 스크립트를 선택하세요.");
    try {
      const selected = await importScript();
      if (!selected || generation !== w.state.generation) return report("");
      const [path,name,body] = selected;
      if (path !== source) return report("등록된 원본과 같은 파일을 선택하세요.");
      w.embedScript(id,source,name,body);
      report("프로젝트에 본문을 포함했습니다. 내보내면 scripts 폴더에 저장됩니다.");
    } catch { report("2MB 이하의 UTF-8 스크립트를 선택하세요."); }
  }
  async function run(path:string, args:string[]) {
    running(true);
    report("실행 대기 중");
    try {
      const code = await runScript(path,args);
      report(code === null ? "취소됨" : "종료 코드 " + code);
    } catch { report("실행 실패 · 경로와 인자, 런타임을 확인하세요."); }
    finally { running(false); }
  }
  return (
      <div class={css.section}>
        <div class={css.row}>
          <strong class={grow}>스크립트 · 참조</strong>
          <Show when={native}><button onClick={() => void load()}>로컬 불러오기</button></Show>
          <button onClick={() => w.register()}>＋ 사용자 스크립트</button>
        </div>
        <Show when={w.node?.kind === "Script"}>
          <span class={muted}>파일이나 기능을 선택한 뒤 대상 노드 위로 스크립트를 끌어 놓으세요.</span>
        </Show>
        <Show when={w.node?.kind === "Model"}>
          <span class={muted}>선택한 스크립트는 이 모델이 연결된 역할 문서에만 들어갑니다.</span>
        </Show>
        <span role="status">{message()}</span>
        <For each={p.scripts} keyed={(s) => s.id}>
          {(s) => (
            <div class={css.item} id={"script-" + s().id} tabindex={-1}>
              <div class={css.row}>
                <ScriptChoice script={s().id}/>
                <span class={muted}>{s().reference ? "참조" : "스크립트"} · {s().id}</span>
                <Show when={s().body !== undefined} fallback={<span class={grow} data-tip={s().path}>{s().path}</span>}>
                  <input class={grow} data-field="path" aria-label="스크립트 출력 경로" value={s().path} onInput={e => w.script(s().id,e.currentTarget.value)}/>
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
                    <Show when={!s().reference && native}>
                      <button onClick={() => void embed(s().id,s().path)}>배포본에 포함</button>
                    </Show>
                    <Show when={!s().reference && native}><button disabled={busy()} onClick={() => void run(s().path,[])}>실행</button></Show>

                  </div>
                }
              >
                <textarea
                  data-field="body"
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
                    <label>플래그 · 인자 설명<textarea value={a().notes ?? ""} onInput={e => w.updateAction(s().id,a().id,{notes:e.currentTarget.value})}/></label>
                    <label>인자<input placeholder="input.md" value={a().args} onInput={e => w.updateAction(s().id,a().id,{args:e.currentTarget.value})}/></label>
                    <div class={css.row}>
                      <Show when={native && s().body === undefined}>
                        <button disabled={busy()} onClick={() => void run(s().path,[a().command ?? "",a().flags,a().args])}>기능 실행</button>
                      </Show>
                      <ScriptChoice script={s().id} action={a().id}/>
                      <button data-tip="모든 노드에서 기능 삭제" onClick={() => w.updateAction(s().id,a().id)}>기능 삭제</button>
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
  );
}
