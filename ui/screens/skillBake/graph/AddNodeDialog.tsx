import { For, onSettled } from "solid-js";
import { NODE_KINDS } from "../../../shared/nodeKinds";
import type { Kind } from "../../../services/bake";
import * as css from "./AddNodeDialog.css";

/** 툴바 '노드 추가' 드롭다운 — 클릭하면 바로 추가하고, 캔버스로 끌어다 놓으면 그 위치에 추가한다. */
export function AddNodeDialog(props: {
  kinds: readonly Kind[];
  anchor?: HTMLElement;
  add: (kind: Kind) => void;
  onDragStart: (kind: Kind, e: PointerEvent) => void;
  close: () => void;
}) {
  let menu: HTMLDivElement | undefined;
  onSettled(() => {
    const outside = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (menu?.contains(target) || props.anchor?.contains(target)) return;
      props.close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      props.close();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", key, true);
    };
  });

  function down(e: PointerEvent, kind: Kind) {
    if (e.button !== 0) return;
    props.onDragStart(kind, e);
  }

  return (
    <div ref={menu} class={css.menu} role="menu" aria-label="노드 추가">
      <For each={props.kinds}>
        {kind => {
          const { icon: Icon, label, tone } = NODE_KINDS[kind];
          return (
            <button type="button" role="menuitem" class={css.item({ tone })}
              onPointerDown={e => down(e, kind)}
              onClick={() => { props.close(); props.add(kind); }}>
              <span class={css.badge}><Icon aria-hidden="true" /></span>
              <span class={css.label}>{label}</span>
            </button>
          );
        }}
      </For>
    </div>
  );
}
