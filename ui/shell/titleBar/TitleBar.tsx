import { onSettled, Show } from "solid-js";
import { minimize, maximize, requestClose } from "../../services/window";
import { desktop, nativeWindowControls } from "../../services/native";
import { setWindowTitleSlot } from "../../shared/state/windowTitle";
import * as css from "./TitleBar.css";

import Minus from "@lucide/solid/icons/minus";
import Square from "@lucide/solid/icons/square";
import X from "@lucide/solid/icons/x";

/** Main-column top drag strip on desktop, hosting the active screen title and window controls. */
export function TitleBar() {
  onSettled(() => () => setWindowTitleSlot(null));
  return (
    <div data-tauri-drag-region class={css.bar} data-native-controls={nativeWindowControls ? "" : undefined}>
      <div ref={el => setWindowTitleSlot(el)} data-tauri-drag-region class={css.titleSlot} />
      <Show when={desktop && !nativeWindowControls}>
        <button type="button" aria-label="최소화" data-tip="최소화" onClick={() => void minimize()}><Minus /></button>
        <button type="button" aria-label="최대화 또는 복원" data-tip="최대화 또는 복원" onClick={() => void maximize()}><Square /></button>
        <button type="button" aria-label="닫기" data-tip="닫기" data-close="" onClick={() => void requestClose()}><X /></button>
      </Show>
    </div>
  );
}
