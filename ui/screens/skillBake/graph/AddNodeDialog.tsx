import BookOpenText from "@lucide/solid/icons/book-open-text";
import Cpu from "@lucide/solid/icons/cpu";
import FileCode from "@lucide/solid/icons/file-code";
import Share2 from "@lucide/solid/icons/share-2";
import Sparkles from "@lucide/solid/icons/sparkles";
import UserRound from "@lucide/solid/icons/user-round";
import X from "@lucide/solid/icons/x";
import { For, onSettled } from "solid-js";
import { kindLabel } from "../state/graph";
import type { Kind } from "../../../services/bake";
import * as css from "./AddNodeDialog.css";

const icons: Partial<Record<Kind, typeof Cpu>> = {
  Role: UserRound,
  Skill: Sparkles,
  SharedSkill: Share2,
  Docs: BookOpenText,
  Model: Cpu,
  Script: FileCode,
};

/** 툴바 '노드 추가'의 고르기 창 — 종류 하나를 누르면 추가하고 닫힌다. */
export function AddNodeDialog(props: { kinds: readonly Kind[]; add: (kind: Kind) => void; close: () => void }) {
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
            const Icon = icons[kind] ?? Sparkles;
            return (
              <button class={css.tile({ kind })} onClick={() => { props.add(kind); props.close(); }}>
                <span class={css.badge}><Icon /></span>
                <span class={css.label}>{kindLabel(kind)}</span>
              </button>
            );
          }}
        </For>
      </div>
    </dialog>
  );
}
