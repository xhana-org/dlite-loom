import Trash from "@lucide/solid/icons/trash";
import { Show } from "solid-js";
import { work as w } from "../state/workspaceStore";
import { Checks } from "./Checks";
import * as css from "./CommandDocs.css";

/** The preset's command documents. Only a user's own document can be deleted. */
export function CommandDocs() {
  const picks = (): string[] => (w.node?.kind === "Command" ? w.node.list : []);
  return (
    <div class={css.section}>
      <Checks label="명령 문서" section="commands" ids={Object.keys(w.state.preset.commands)} checked={(id) => picks().includes(id)}
        onCheck={w.check} beside={(id) =>
        <>
          <label class={css.inline} title="명령 설명과 사용법을 역할 문서에 포함합니다">
            <input type="checkbox" aria-label={id + " 인라인"} disabled={!picks().includes(id)}
              checked={w.node?.kind === "Command" && !!w.node.holder.inlineCommands?.includes(id)}
              onChange={(e) => w.inlineCommand(id, e.currentTarget.checked)} />
            인라인
          </label>
          <Show when={!w.fixed(id)}>
            <button aria-label="문서 삭제" class={css.danger} onClick={() => w.removeDoc(id)}><Trash /></button>
          </Show>
        </>} />
      <div class={css.row}><button onClick={() => w.addDoc()}>+ 문서</button></div>
    </div>
  );
}
