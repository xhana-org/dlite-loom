import Trash from "@lucide/solid/icons/trash";
import { For, Show } from "solid-js";
import { work as w } from "../state/workspaceStore";
import * as css from "./SharedDocs.css";

/** The shared skill's documents. Picked under a host, each turns on or off for that host alone; a name opens
 * the document, and only a user's own document can be deleted. */
export function SharedDocs() {
  const host = () => w.state.project.nodes.find((n) => n.id === w.state.session.host && n.docked?.includes(w.node?.id ?? ""));
  return (
    <div class={css.section}>
      <Show when={host()}>{(h) => <span class={css.muted}>{h().name.text}에서 읽을 문서</span>}</Show>
      <ul class={css.list} aria-label="공용 스킬 문서">
        <For each={w.node?.docs ?? []}>{(doc) => (
          <li class={css.item}>
            <Show when={host()}>{(h) => {
              const read = () => !!h().picks?.includes(doc.id);
              return <input type="checkbox" aria-label={`${doc.name.text} 읽기`} checked={read()}
                disabled={read() && h().picks?.length === 1}
                onChange={(e) => w.read(h().id, doc.id, e.currentTarget.checked)} />;
            }}</Show>
            <button class={css.name} aria-current={w.state.session.page === doc.id ? "true" : "false"}
              onClick={() => w.openDoc(doc.id)}>{doc.name.text}</button>
            <Show when={!w.shipped(doc.id)}>
              <button aria-label="문서 삭제" class={css.danger} onClick={() => w.removeDoc(doc.id)}><Trash /></button>
            </Show>
          </li>
        )}</For>
      </ul>
      <div class={css.row}><button onClick={() => w.addDoc()}>+ 문서</button></div>
    </div>
  );
}
