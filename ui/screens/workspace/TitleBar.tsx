import { minimize, maximize, requestClose } from "../../services/window";
import { native } from "../../services/external";
import { Show } from "solid-js";
import * as css from "./Workspace.css";

export type Screen = "session"|"bake"|"git";

const Gear = () => (
  <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={2} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>
    <circle cx={12} cy={12} r={3}/>
  </svg>
);

export function TitleBar(props:{screen:Screen; select:(screen:Screen)=>void; importFiles:(files:File[])=>void; openSettings:()=>void}) {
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
      <button aria-label="설정" title="설정" style={{display:"inline-flex","align-items":"center",gap:"6px"}} onClick={() => props.openSettings()}><Gear/>설정</button>
      <Show when={native}>
        <button aria-label="최소화" onClick={() => void minimize()}>─</button>
        <button aria-label="최대화 또는 복원" onClick={() => void maximize()}>□</button>
        <button aria-label="닫기" onClick={() => void requestClose()}>×</button>
      </Show>
    </nav>
  );
}
