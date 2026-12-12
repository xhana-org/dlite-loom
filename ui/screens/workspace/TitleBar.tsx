import { minimize, maximize, requestClose } from "../../services/window";
import { native } from "../../services/external";
import { Show } from "solid-js";
import * as css from "./Workspace.css";

export type Screen = "session"|"bake"|"git";

export function TitleBar(props:{screen:Screen; select:(screen:Screen)=>void; importFiles:(files:File[])=>void}) {
  let picker!: HTMLInputElement;
  return (
    <nav data-tauri-drag-region class={css.nav}>
      <strong data-tauri-drag-region>◈　DliteLoom</strong>
      <button aria-pressed={props.screen === "session" ? "true" : "false"} onClick={() => props.select("session")}>세션</button>
      <button aria-pressed={props.screen === "bake" ? "true" : "false"} onClick={() => props.select("bake")}>스킬 베이크</button>
      <button aria-pressed={props.screen === "git" ? "true" : "false"} onClick={() => props.select("git")}>Git</button>
      <input hidden ref={picker} type="file" multiple accept=".md,.yaml,.yml" onChange={e => {
        props.importFiles(Array.from(e.currentTarget.files ?? []));
        e.currentTarget.value = "";
      }}/>
      <button onClick={() => picker.click()}>＋ 문서 가져오기</button>
      <Show when={native}>
        <button aria-label="최소화" onClick={() => void minimize()}>─</button>
        <button aria-label="최대화 또는 복원" onClick={() => void maximize()}>□</button>
        <button aria-label="닫기" onClick={() => void requestClose()}>×</button>
      </Show>
    </nav>
  );
}
