import { createSignal, For, onSettled, Show } from "solid-js";
import { native } from "../../services/native";
import { can } from "../../services/host";
import { hostFolders, pickNativeFolder, type Folder, type FolderPage } from "../../services/workspaces";
import * as css from "./FolderPicker.css";

const [visible, setVisible] = createSignal(false);
let resolve: ((folder:Folder|null)=>void)|undefined;

export function pickWorkspaceFolder() {
  if (!can("manage") || resolve) return Promise.resolve(null);
  if (native) return pickNativeFolder();
  return new Promise<Folder|null>(done => {
    resolve = done;
    setVisible(() => true);
  });
}

function finish(folder:Folder|null) {
  resolve?.(folder);
  resolve = undefined;
  setVisible(() => false);
}

export function FolderPicker() {
  return <Show when={visible()}><Browser/></Show>;
}

function Browser() {
  let dialog!: HTMLDialogElement;
  let list!: HTMLDivElement;
  const [page,setPage] = createSignal<FolderPage>();
  const [busy,setBusy] = createSignal(false);
  const [error,setError] = createSignal("");
  const [offset,setOffset] = createSignal(0);
  async function browse(path:string|null, start=0) {
    setBusy(() => true);
    setError(() => "");
    try {
      const result = await hostFolders(path,start);
      setPage(() => result);
      setOffset(() => start);
      list.scrollTop = 0;
    } catch (e) {
      setError(() => e === "OFFLINE" ? "PC 연결이 끊어졌습니다." : e === "DENIED" ? "완전 권한이 필요합니다." : "이 위치를 읽을 수 없습니다.");
    } finally { setBusy(() => false); }
  }
  onSettled(() => {
    dialog.showModal();
    void browse(null);
    return () => { dialog.close(); if (resolve) finish(null); };
  });
  const path = () => page()?.current?.[0] ?? null;
  return <dialog ref={dialog} class={css.dialog} aria-label="PC 폴더 선택"
    onCancel={e=>{e.preventDefault();finish(null);}}>
    <div class={css.row}>
      <button disabled={busy()} onClick={()=>void browse(null)}>내 PC</button>
      <button disabled={!path() || busy()} onClick={()=>void browse(page()?.parent ?? null)}>↑ 상위 폴더</button>
    </div>
    <p class={css.path}>{path() ?? "홈 및 드라이브"}</p>
    <div class={css.list} ref={list} aria-busy={busy() ? "true" : "false"}>
      <For each={page()?.entries}>{entry =>
        <button class={css.folder} disabled={busy()} onClick={()=>void browse(entry[0])}>{entry[1]}　›</button>}
      </For>
      <Show when={!busy() && page()?.entries.length === 0}>하위 폴더가 없습니다.</Show>
    </div>
    <Show when={busy() || error()}><p role="status">{busy() ? "불러오는 중…" : error()}</p></Show>
    <div class={css.row}>
      <Show when={offset()}><button disabled={busy()} onClick={()=>void browse(path(),Math.max(0,offset()-100))}>이전</button></Show>
      <Show when={page()?.more}><button disabled={busy()} onClick={()=>void browse(path(),offset()+(page()?.entries.length ?? 0))}>다음</button></Show>
      <button onClick={()=>finish(null)}>취소</button>
      <button disabled={busy() || !path() || !can("manage")} onClick={()=>finish(page()?.current ?? null)}>이 폴더 선택</button>
    </div>
  </dialog>;
}
