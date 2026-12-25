import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { minimize, maximize, requestClose } from "../../services/window";
import { desktop, nativeWindowControls } from "../../services/native";
import { currentStatus } from "../../services/host";
import * as css from "./TitleBar.css";

import logo from "../../shared/dlite-loom-header.png";
import Settings from "@lucide/solid/icons/settings";
import Smartphone from "@lucide/solid/icons/smartphone";
import Minus from "@lucide/solid/icons/minus";
import Square from "@lucide/solid/icons/square";
import X from "@lucide/solid/icons/x";

export function TitleBar(props: {
  compact: boolean;
  nav: JSX.Element;
  openSettings: () => void;
  openRemote: () => void;
}) {
  return (
    <nav data-tauri-drag-region class={css.nav} data-native-controls={nativeWindowControls ? "" : undefined}>
      <strong data-tauri-drag-region><img src={logo} alt="" draggable={false} />DliteLoom</strong>
      <Show when={!props.compact}>
        <div class={css.navSlot}>{props.nav}</div>
        <Show when={currentStatus().principal.kind === "local"}>
          <button aria-label="원격 접근" data-tip="원격 접근" onClick={() => props.openRemote()}><Smartphone /></button>
        </Show>
        <button aria-label="설정" data-tip="설정" onClick={() => props.openSettings()}><Settings /></button>
      </Show>
      <Show when={desktop && !nativeWindowControls}>
        <button aria-label="최소화" data-tip="최소화" onClick={() => void minimize()}><Minus /></button>
        <button aria-label="최대화 또는 복원" data-tip="최대화 또는 복원" onClick={() => void maximize()}><Square /></button>
        <button aria-label="닫기" data-tip="닫기" data-close="" onClick={() => void requestClose()}><X /></button>
      </Show>
    </nav>
  );
}
