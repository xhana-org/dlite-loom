import { createEffect, createSignal, Show } from "solid-js";
import { inspectFiles, native, pickScript, runScript } from "../../../services/external";
import type { ActionBlock, PathBlock } from "../../../services/bake";
import { work as w } from "../state/workspaceStore";
import * as css from "./ScriptBlocks.css";

const [report, setReport] = createSignal("");
const [busy, setBusy] = createSignal(false);

/** Runs a script file here, saying how it ended. */
async function run(path: string, args: string[]) {
  setBusy(true);
  setReport("실행 대기 중");
  try {
    const code = await runScript(path, args);
    setReport(code === null ? "취소됨" : "종료 코드 " + code);
  } catch { setReport("실행 실패 · 경로와 인자, 런타임을 확인하세요."); }
  finally { setBusy(false); }
}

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
  return <>
    <span class={[css.grow, css.muted]} role="status">{status()}</span>
    <button onClick={() => refresh((n) => n + 1)}>재확인</button>
  </>;
}

/** A script's file: where it is, whether agents run it or only read it, and running it here. */
export function ScriptFile(props: { index: number; block: PathBlock }) {
  async function pick() {
    const generation = w.state.generation;
    try {
      const path = await pickScript();
      if (path && generation === w.state.generation) w.updateScriptBlock(props.index, { path });
    } catch { setReport("스크립트를 가져올 수 없습니다."); }
  }
  return <div class={css.item}>
    <div class={css.row}>
      <span class={css.grow} data-tip={props.block.path}>{props.block.path}</span>
      <Show when={native}><button onClick={() => void pick()}>파일 바꾸기</button></Show>
    </div>
    <div class={css.row}>
      <label class={css.row}>
        <input type="checkbox" checked={!!props.block.reference}
          onChange={(e) => w.updateScriptBlock(props.index, { reference: e.currentTarget.checked })} />
        참조만 (실행하지 않음)
      </label>
      <PathStatus path={props.block.path} />
      <Show when={!props.block.reference && native}><button disabled={busy()} onClick={() => void run(props.block.path, [])}>실행</button></Show>
    </div>
    <span role="status">{report()}</span>
  </div>;
}

/** One way to run the script's file. */
export function ScriptAction(props: { index: number; block: ActionBlock; file?: string }) {
  const field = (key: keyof ActionBlock) => (e: { currentTarget: { value: string } }) => w.updateScriptBlock(props.index, { [key]: e.currentTarget.value });
  return <div class={css.action}>
    <label>기능 이름<input value={props.block.action} onInput={field("action")} /></label>
    <label>하위 명령 (선택)<input placeholder="build" value={props.block.command ?? ""} onInput={field("command")} /></label>
    <label>플래그<input placeholder="--format json" value={props.block.flags ?? ""} onInput={field("flags")} /></label>
    <label>플래그 · 인자 설명<textarea value={props.block.notes ?? ""} onInput={field("notes")} /></label>
    <label>인자<input placeholder="input.md" value={props.block.args ?? ""} onInput={field("args")} /></label>
    <Show when={native && props.file}>
      <div class={css.row}>
        <button disabled={busy()} onClick={() => void run(props.file!, [props.block.command ?? "", props.block.flags ?? "", props.block.args ?? ""])}>기능 실행</button>
      </div>
    </Show>
  </div>;
}
