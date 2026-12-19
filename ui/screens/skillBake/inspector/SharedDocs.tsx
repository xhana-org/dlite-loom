import Trash from "@lucide/solid/icons/trash";
import { For, Show } from "solid-js";
import { work as w } from "../state/workspaceStore";
import * as css from "./SharedDocs.css";

/** The shared skill's documents, and which of them each host it stacks on reads. A name opens the document. */
export function SharedDocs() {
  const docs = () => w.node?.docs ?? [];
  const hosts = () => w.state.project.nodes.filter((n) => n.docked?.includes(w.node?.id ?? ""));
  return (
    <div class={css.section}>
      <table class={css.table} aria-label="공용 스킬 문서">
        <thead><tr>
          <th>문서</th>
          <For each={hosts()}>{(host) => <th><span class={css.host} title={host.name.text}>{host.name.text}</span></th>}</For>
          <th />
        </tr></thead>
        <tbody>
          <For each={docs()}>{(doc) => (
            <tr>
              <td>
                <button class={css.name} aria-current={w.state.session.page === doc.id ? "true" : "false"}
                  onClick={() => w.openDoc(doc.id)}>{doc.name.text}</button>
              </td>
              <For each={hosts()} keyed={false}>{(host) => {
                const read = () => !!host().picks?.includes(doc.id);
                return <td>
                  <input type="checkbox" aria-label={`${host().name.text}에서 읽기`} checked={read()}
                    disabled={read() && host().picks?.length === 1}
                    onChange={(e) => w.read(host().id, doc.id, e.currentTarget.checked)} />
                </td>;
              }}</For>
              <td><button aria-label="문서 삭제" class={css.danger} onClick={() => w.removeDoc(doc.id)}><Trash /></button></td>
            </tr>
          )}</For>
        </tbody>
      </table>
      <div class={css.row}>
        <button onClick={() => w.addDoc()}>+ 문서</button>
        <Show when={!hosts().length}><span class={css.muted}>역할에 쌓으면 역할마다 읽을 문서를 고를 수 있어요.</span></Show>
      </div>
    </div>
  );
}
