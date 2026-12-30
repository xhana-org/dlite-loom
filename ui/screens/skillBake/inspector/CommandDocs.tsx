import Trash from "@lucide/solid/icons/trash";
import { Show } from "solid-js";
import { CyclePicker } from "../../../shared/components/CyclePicker";
import { work as w } from "../state/workspaceStore";
import { Checks } from "./Checks";
import * as css from "./CommandDocs.css";

const INLINE_MODES = [
  { value: "progressive", label: "점진적 공개" },
  { value: "inline", label: "상위 본문에 인라인" },
] as const;

/** The commands a list may hold. One the app comes with is put on or taken off; only a user's own is deleted. */
export function CommandDocs() {
  const picks = (): string[] => (w.node?.kind === "Command" ? Object.keys(w.node.list.commands) : []);
  return (
    <div class={css.section}>
      <Checks label="명령 문서" section={w.node?.path ?? ""} ids={w.commandIds()} checked={(id) => picks().includes(id)}
        onCheck={w.check} beside={(id) =>
        <>
          <CyclePicker
            label={`${id} 포함 방식`}
            options={INLINE_MODES}
            disabled={!picks().includes(id)}
            value={w.node?.kind === "Command" && w.node.list.commands[id]?.inline ? "inline" : "progressive"}
            pick={(next) => w.inlineCommand(id, next === "inline")}
          />
          <Show when={!w.shippedCommand(id)}>
            <button type="button" aria-label="문서 삭제" data-tip="문서 삭제" class={css.danger} onClick={() => w.removeDoc(id)}><Trash aria-hidden="true" /></button>
          </Show>
        </>} />
      <div class={css.row}><button type="button" onClick={() => w.addDoc()}>+ 문서</button></div>
    </div>
  );
}
