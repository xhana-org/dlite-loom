import { createEffect, For, Show } from "solid-js";
import { can } from "../../../services/host";
import { useAgent } from "../state/agentContext";
import { ToolDetail } from "./Message";
import * as css from "./PermissionDialog.css";

/** Rejections first, the plain allow last: it is the one the dialog's last button stands for. */
const ORDER = ["reject_always", "reject_once", "allow_always", "allow_once"];

/** A tool waiting for the user's answer, over the conversation: what it will do and the agent's
 * choices. Esc puts it aside; the feed keeps a way back to it. */
export function PermissionDialog() {
  const chat = useAgent();
  let dialog!: HTMLDialogElement;
  const ask = () => chat.active() ? chat.status()?.permissions.find(p => p.request !== chat.setAside()) : undefined;
  const choices = () => [...ask()?.choices ?? []].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));

  createEffect(() => ask()?.request, request => {
    if (request === undefined) return;
    dialog.showModal();
    return () => dialog.close();
  });

  return <dialog ref={dialog} class={css.permissionDialog} aria-label="도구 실행 허가 요청"
    onCancel={e => {
      e.preventDefault();
      const request = ask()?.request;
      if (request !== undefined) chat.putAside(request);
    }}>
    <strong>도구 실행 허가 요청</strong>
    <Show when={ask()}>{current =>
      <div class={css.detail} aria-live="polite">
        <p class={css.title}>{current().tool.title || current().tool.name || "도구"}
          <Show when={current().tool.kind}><span>{current().tool.kind}</span></Show>
        </p>
        <ToolDetail call={current().tool} />
      </div>}
    </Show>
    <div class={css.choices}>
      <button onClick={() => { const request = ask()?.request; if (request !== undefined) chat.putAside(request); }}>대화에서 보기</button>
      <Show when={can("manage")}>
        <For each={choices()} keyed={false}>{choice =>
          <button data-kind={choice().kind} onClick={() => chat.answer(ask()!.request, choice().id)}>{choice().name}</button>}
        </For>
      </Show>
    </div>
  </dialog>;
}
