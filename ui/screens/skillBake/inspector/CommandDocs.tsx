import Trash from "@lucide/solid/icons/trash";
import { For, Show } from "solid-js";
import { work as w } from "../state/workspaceStore";
import * as css from "./CommandDocs.css";

/** The command documents. Each turns on or off for the command list that is the document; a name opens the
 * document, and only a user's own document can be deleted. */
export function CommandDocs() {
  const picks = () => (w.node?.node as { commands?: string[] } | undefined)?.commands ?? [];
  return (
    <div class={css.section}>
      <ul class={css.list} aria-label="명령 문서">
        <For each={Object.keys(w.state.loom.commands)}>{(id) => (
          <li class={css.item}>
            <input type="checkbox" aria-label={`${id} 읽기`} checked={picks().includes(id)}
              onChange={(e) => w.read(id, e.currentTarget.checked)} />
            <button class={css.name} aria-current={w.state.session.page === `commands.${id}` ? "true" : "false"}
              onClick={() => w.openDoc(`commands.${id}`)}>{id}</button>
            <Show when={!w.fixed(id)}>
              <button aria-label="문서 삭제" class={css.danger} onClick={() => w.removeDoc(id)}><Trash /></button>
            </Show>
          </li>
        )}</For>
      </ul>
      <div class={css.row}><button onClick={() => w.addDoc()}>+ 문서</button></div>
    </div>
  );
}
