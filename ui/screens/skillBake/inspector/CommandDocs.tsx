import Trash from "@lucide/solid/icons/trash";
import { Show } from "solid-js";
import { work as w } from "../state/workspaceStore";
import { Checks } from "./Checks";
import * as css from "./CommandDocs.css";

/** The loom's command documents. Only a user's own document can be deleted. */
export function CommandDocs() {
  const picks = (): string[] => (w.node?.kind === "Command" ? w.node.list : []);
  return (
    <div class={css.section}>
      <Checks label="명령 문서" section="commands" ids={Object.keys(w.state.loom.commands)} checked={(id) => picks().includes(id)}
        onCheck={w.check} beside={(id) =>
        <Show when={!w.fixed(id)}>
          <button aria-label="문서 삭제" class={css.danger} onClick={() => w.removeDoc(id)}><Trash /></button>
        </Show>} />
      <div class={css.row}><button onClick={() => w.addDoc()}>+ 문서</button></div>
    </div>
  );
}
