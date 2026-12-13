import { minimize, maximize, requestClose } from "../../services/window";
import { native } from "../../services/external";
import { currentStatus } from "../../services/host";
import { Show } from "solid-js";
import * as css from "./Workspace.css";

export type Screen = "session"|"bake"|"git";

import Layers from "@lucide/solid/icons/layers";
import MessagesSquare from "@lucide/solid/icons/messages-square";
import Workflow from "@lucide/solid/icons/workflow";
import GitBranch from "@lucide/solid/icons/git-branch";
import FilePlus from "@lucide/solid/icons/file-plus";
import Settings from "@lucide/solid/icons/settings";
import Smartphone from "@lucide/solid/icons/smartphone";
import Minus from "@lucide/solid/icons/minus";
import Square from "@lucide/solid/icons/square";
import X from "@lucide/solid/icons/x";

export function TitleBar(props:{screen:Screen; select:(screen:Screen)=>void; importFiles:(files:File[])=>void; openSettings:()=>void; openRemote:()=>void}) {
  let picker!: HTMLInputElement;
  return (
    <nav data-tauri-drag-region class={css.nav}>
      <strong data-tauri-drag-region><Layers/>DliteLoom</strong>
      <button aria-pressed={props.screen === "session" ? "true" : "false"} onClick={() => props.select("session")}><MessagesSquare/>세션</button>
      <button aria-pressed={props.screen === "bake" ? "true" : "false"} onClick={() => props.select("bake")}><Workflow/>스킬 베이크</button>
      <button aria-pressed={props.screen === "git" ? "true" : "false"} onClick={() => props.select("git")}><GitBranch/>Git</button>
      <input hidden ref={picker} type="file" multiple accept=".md,.yaml,.yml" onChange={e => {
        props.importFiles(Array.from(e.currentTarget.files ?? []));
        e.currentTarget.value = "";
      }}/>
      <button onClick={() => picker.click()}><FilePlus/>문서 가져오기</button>
      <Show when={currentStatus().principal.kind === "local"}>
        <button aria-label="원격 접근" data-tip="원격 접근" onClick={() => props.openRemote()}><Smartphone/></button>
      </Show>
      <button aria-label="설정" data-tip="설정" onClick={() => props.openSettings()}><Settings/></button>
      <Show when={native}>
        <button aria-label="최소화" data-tip="최소화" onClick={() => void minimize()}><Minus/></button>
        <button aria-label="최대화 또는 복원" data-tip="최대화 또는 복원" onClick={() => void maximize()}><Square/></button>
        <button aria-label="닫기" data-tip="닫기" data-close="" onClick={() => void requestClose()}><X/></button>
      </Show>
    </nav>
  );
}
