import Trash from "@lucide/solid/icons/trash";
import { For, Show } from "solid-js";
import { work as w } from "../state/workspaceStore";
import * as css from "./CommandDocs.css";

/** The command documents. Each turns on or off for the command node that is the document; a name opens the
 * document, and only a user's own document can be deleted. */
export function CommandDocs() {
  return (
    <div class={css.section}>
      <ul class={css.list} aria-label="명령 문서">
        <For each={w.state.project.commands ?? []}>{(doc) => (
          <li class={css.item}>
            <input type="checkbox" aria-label={`${doc.id} 읽기`} checked={!!w.node?.picks?.includes(doc.id)}
              onChange={(e) => w.read(doc.id, e.currentTarget.checked)} />
            <button class={css.name} aria-current={w.state.session.page === doc.id ? "true" : "false"}
              onClick={() => w.openDoc(doc.id)}>{doc.id}</button>
            <Show when={!w.fixed(doc.id)}>
              <button aria-label="문서 삭제" class={css.danger} onClick={() => w.removeDoc(doc.id)}><Trash /></button>
            </Show>
          </li>
        )}</For>
      </ul>
      <div class={css.row}><button onClick={() => w.addDoc()}>+ 문서</button></div>
    </div>
  );
}
