import { formatCatalog, parseCatalog, defaultCatalog } from "../state/models";
import { work as w } from "../state/workspaceStore";
import * as css from "../Workspace.css";
import * as local from "./Document.css";

/** Model definitions as tab-indented text; stored as parsed JSON, never typed as JSON. */
export function Catalog() {
  // Read once: the textarea owns the text while typing so the caret never jumps.
  const initial = formatCatalog(w.state.project.catalog ?? defaultCatalog);
  let area!: HTMLTextAreaElement;
  function commit() {
    w.catalog(parseCatalog(area.value));
  }
  function indent(outdent: boolean) {
    const { selectionStart: start, selectionEnd: end, value } = area;
    const from = value.lastIndexOf("\n", start - 1) + 1;
    if (!outdent && start === end) {
      document.execCommand("insertText", false, "\t");
      return;
    }
    const lines = value.slice(from, end).split("\n");
    const next = lines.map((l) => outdent ? l.replace(/^(\t| {1,2})/, "") : "\t" + l).join("\n");
    area.setSelectionRange(from, end);
    document.execCommand("insertText", false, next);
    area.setSelectionRange(from, from + next.length);
  }
  return <>
    <div class={css.bar}>
      <strong class={css.grow}>모델 정의</strong>
      <span class={css.muted}>공급자 → 탭 → 모델 → 탭 탭 → 추론 강도 · "? 문구"는 위 모델을 쓰는 경우</span>
    </div>
    <textarea ref={area} class={[css.paper, local.catalog]} aria-label="모델 정의" spellcheck={false}
      value={initial} onInput={commit}
      onKeyDown={(e) => {
        if (e.key !== "Tab" || e.isComposing) return;
        e.preventDefault();
        indent(e.shiftKey);
      }} />
  </>;
}
