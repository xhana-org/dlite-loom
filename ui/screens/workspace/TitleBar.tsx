import { minimize, maximize, requestClose } from "../../services/window";
import { native } from "../../services/external";
import { currentStatus } from "../../services/host";
import { Show } from "solid-js";
import * as css from "./TitleBar.css";

export type Screen = "session"|"bake"|"git";

import logo from "../../shared/dlite-loom.png";
import MessagesSquare from "@lucide/solid/icons/messages-square";
import Workflow from "@lucide/solid/icons/workflow";
import GitBranch from "@lucide/solid/icons/git-branch";
import Settings from "@lucide/solid/icons/settings";
import Smartphone from "@lucide/solid/icons/smartphone";
import Menu from "@lucide/solid/icons/menu";
import Minus from "@lucide/solid/icons/minus";
import Square from "@lucide/solid/icons/square";
import X from "@lucide/solid/icons/x";

export function TitleBar(props:{status:string; drawer:boolean; toggleDrawer:()=>void; screen:Screen; select:(screen:Screen)=>void; openSettings:()=>void; openRemote:()=>void}) {
  return (
    <nav data-tauri-drag-region class={css.nav}>
      <button class={css.menu} aria-label="워크스페이스" aria-expanded={props.drawer?"true":"false"}
        aria-controls="workspace-list" onClick={props.toggleDrawer}><Menu/></button>
      <strong data-tauri-drag-region><img src={logo} alt="" draggable={false}/>DliteLoom</strong>
      <button aria-pressed={props.screen === "session" ? "true" : "false"} onClick={() => props.select("session")}><MessagesSquare/>세션</button>
      <button aria-pressed={props.screen === "bake" ? "true" : "false"} onClick={() => props.select("bake")}><Workflow/>스킬 베이크</button>
      <button class={css.lastTab} aria-pressed={props.screen === "git" ? "true" : "false"} onClick={() => props.select("git")}><GitBranch/>Git</button>
      <Show when={currentStatus().principal.kind === "local"}>
        <button aria-label="원격 접근" data-tip="원격 접근" onClick={() => props.openRemote()}><Smartphone/></button>
      </Show>
      <Show when={props.status}>
        <span class={css.connection} role="status" data-live={props.status==="연결됨"?"yes":"no"}>{props.status}</span>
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
