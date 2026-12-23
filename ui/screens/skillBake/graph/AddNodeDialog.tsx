import X from "@lucide/solid/icons/x";
import { For, onSettled } from "solid-js";
import { NODE_KINDS } from "../../../shared/nodeKinds";
import type { Kind } from "../../../services/bake";
import * as css from "./AddNodeDialog.css";

/** 툴바 '노드 추가'의 고르기 창 — 종류 하나를 누르면 추가하고 닫힌다. */
export function AddNodeDialog(props: {
  kinds: readonly Kind[];
  add: (kind: Kind) => void;
  close: () => void;
}) {
  let panel: HTMLDialogElement | undefined;
  onSettled(() => {
    const element = panel;
    if (!element) return;
    const cancel = (event: Event) => { event.preventDefault(); props.close(); };
    element.addEventListener("cancel", cancel);
    element.showModal();
    return () => { element.removeEventListener("cancel", cancel); element.close(); };
  });
  return (
    <dialog class={css.panel} aria-labelledby="add-node-title" ref={panel}
      onClick={e => { if (e.target === e.currentTarget) props.close(); }}>
      <div class={css.header}>
        <strong id="add-node-title">노드 추가</strong>
        <button class={css.close} aria-label="닫기" onClick={() => props.close()}><X /></button>
      </div>
      <div class={css.grid}>
        <For each={props.kinds}>
          {kind => {
            const { icon: Icon, label, tone } = NODE_KINDS[kind];
            return (
              <button class={css.tile({ tone })} onClick={() => { props.close(); props.add(kind); }}>
                <span class={css.badge}><Icon /></span>
                <span class={css.label}>{label}</span>
              </button>
            );
          }}
        </For>
      </div>
    </dialog>
  );
}
