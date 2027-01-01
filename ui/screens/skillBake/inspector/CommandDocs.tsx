import { CyclePicker } from "../../../shared/components/CyclePicker";
import { work as w } from "../state/workspaceStore";
import { Checks } from "./Checks";
import * as css from "./CommandDocs.css";

const INLINE_MODES = [
  { value: "progressive", label: "점진적 공개" },
  { value: "inline", label: "상위 본문에 인라인" },
] as const;

/** The app's commands a list picks, and how each comes to its role. */
export function CommandDocs() {
  const all = () => w.node?.kind === "Command" && !!w.node.list.all;
  return (
    <div class={css.section}>
      <Checks label="명령 문서" section={w.node?.path ?? ""} ids={w.commandIds()} checked={w.picked}
        disabled={all} onCheck={w.check} beside={(id) =>
          <CyclePicker
            label={`${id} 포함 방식`}
            options={INLINE_MODES}
            disabled={!w.picked(id)}
            value={w.node?.kind === "Command" && w.node.list.commands[id]?.inline ? "inline" : "progressive"}
            pick={(next) => w.inlineCommand(id, next === "inline")}
          />} />
    </div>
  );
}
