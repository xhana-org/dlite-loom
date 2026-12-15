import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { fitScale } from "./prose";
import * as css from "./FitSheet.css";

/** The sheet stays in natural cells. Only the outer box participates in scrolling. */
export function FitSheet(props: { children: JSX.Element; fit: boolean; terminal?: boolean; original?: () => string }) {
  let box!: HTMLDivElement, sheet!: HTMLDivElement, dialog!: HTMLDialogElement;
  const [small, setSmall] = createSignal(false);
  function measure() {
    if (!box.clientWidth || !sheet.offsetWidth) return;
    const scale = props.fit ? fitScale(box.clientWidth, sheet.offsetWidth + 1) : 1;
    sheet.style.transform = scale < 1 ? `scale(${scale})` : "";
    box.style.height = scale < 1 ? `${Math.ceil(sheet.offsetHeight * scale)}px` : "";
    setSmall(() => scale < 0.95);
  }
  onSettled(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(sheet);
    return () => observer.disconnect();
  });
  createEffect(() => props.fit, () => { measure(); });
  function enlarge() {
    dialog.querySelector("pre")!.textContent = props.original!();
    dialog.showModal();
  }
  return <>
    <div ref={box} class={css.fitBox} data-fit={props.fit ? "yes" : undefined}>
      <div ref={sheet} class={css.sheet} data-terminal={props.terminal ? "yes" : undefined}>{props.children}</div>
    </div>
    <Show when={props.original && small()}>
      <button class={css.viewButton} onClick={enlarge}>크게 보기</button>
      <dialog ref={dialog} class={css.fullGrid} aria-label="원본 출력">
        <button class={css.viewButton} onClick={() => dialog.close()}>닫기</button>
        <pre />
      </dialog>
    </Show>
  </>;
}
