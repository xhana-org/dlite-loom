import X from "@lucide/solid/icons/x";
import { For, Show } from "solid-js";
import type { ImageTray as Tray } from "../images/imageTray";
import * as css from "./ImageTray.css";

/** The tray's pictures as a row of thumbnails, each with its own remove button. */
export function ImageTray(props: { tray: Tray; disabled?: boolean }) {
  return <Show when={props.tray.images().length}>
    <ul class={css.tray} aria-label="첨부한 이미지">
      <For each={props.tray.images()} keyed={image => image.id}>{image => (
        <li class={css.thumb}>
          <img src={image().url} alt={image().name} />
          <button type="button" class={css.remove} aria-label={`${image().name} 빼기`} data-tip="빼기"
            disabled={props.disabled} onClick={() => props.tray.remove(image().id)}><X aria-hidden="true" /></button>
        </li>
      )}</For>
    </ul>
  </Show>;
}
