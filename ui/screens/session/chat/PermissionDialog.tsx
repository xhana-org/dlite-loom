import ChevronDown from "@lucide/solid/icons/chevron-down";
import ShieldQuestionMark from "@lucide/solid/icons/shield-question-mark";
import { createEffect, For, Show } from "solid-js";
import { can } from "../../../services/host";
import { Sheet, SheetButton } from "../../../shared/components/Sheet";
import { useAgent } from "../state/agentContext";
import { ToolDetail } from "./Message";
import * as css from "./PermissionDialog.css";

/** Rejections first, the plain allow last: it is the one the sheet's check stands for. */
const ORDER = ["reject_always", "reject_once", "allow_always", "allow_once"];

/** A tool waiting for the user's answer, over the conversation: what it will do, the check for the
 * plain allow and the agent's other choices beside it. Esc or a press outside puts it aside; the
 * feed keeps a way back to it. */
export function PermissionDialog() {
  const chat = useAgent();
  let dialog!: HTMLDialogElement;
  const ask = () => { const waiting = chat.awaiting(); return waiting && "permission" in waiting ? waiting.permission : undefined; };
  const choices = () => can("manage") ? [...ask()?.choices ?? []].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind)) : [];
  const primary = () => choices().at(-1);
  const putAside = () => { const request = ask()?.request; if (request !== undefined) chat.putAside(request); };

  createEffect(() => ask()?.request, request => {
    if (request === undefined) return;
    dialog.showModal();
    return () => dialog.close();
  });

  return <Sheet ref={el => { dialog = el; }} wide dismiss={putAside} icon={<ShieldQuestionMark/>}
    title={ask()?.tool.title || ask()?.tool.name || "도구"} aside={ask()?.tool.kind}
    actions={<SheetButton label="대화에서 보기" run={putAside}><ChevronDown aria-hidden="true"/></SheetButton>}
    confirm={primary() ? { label: primary()!.name, run: () => chat.answer(ask()!.request, primary()!.id) } : undefined}>
    <Show when={ask()}>{current =>
      <div class={css.detail} aria-live="polite"><ToolDetail call={current().tool}/></div>}
    </Show>
    <Show when={choices().length > 1}>
      <div class={css.choices}>
        <For each={choices().slice(0, -1)} keyed={false}>{choice =>
          <button type="button" data-kind={choice().kind} onClick={() => chat.answer(ask()!.request, choice().id)}>{choice().name}</button>}
        </For>
      </div>
    </Show>
  </Sheet>;
}
