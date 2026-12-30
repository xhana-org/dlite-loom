import { onSettled } from "solid-js";
import { previewPath, writeText } from "../../../services/files";
import { highlightLines, type SyntaxSpan } from "../../../shared/codeHighlight";
import { postNotice } from "../../../shared/interactions/notices";
import { beforePageExit } from "../../../shared/state/pageExit";
import { paintSyntaxBlock } from "../../../shared/syntaxHighlightDom";
import * as css from "./TextEditor.css";

/** A pause in typing this long saves. */
const PAUSE_MS = 1000;
/** Colors catch up with typing after this long. */
const COLOR_MS = 120;
/** A longer text stays plain. */
const COLOR_LIMIT = 256 * 1024;

const WHY: Record<string, string> = {
  CHANGED: "파일이 그사이 다른 내용으로 바뀌었어요.",
  WRITE: "파일에 쓸 수 없어요.",
  path: "파일을 찾을 수 없어요.",
  large: "파일이 너무 커요.",
  DENIED: "이 기기에는 파일을 고칠 권한이 없어요.",
  OFFLINE: "연결이 끊겨 있어요.",
};

/**
 * A text file as one string with `\n` alone, typed into a textarea over its painted copy. Saves on a pause and on leaving;
 * the file's own line endings and the check against a newer file are the host's (`fs_write`).
 */
export function TextEditor(props: {
  path: string;
  text: string;
  revision: string;
  /** 1-based line the caret starts on. */
  line: number;
  /** The text now in the file, and the revision it is. */
  onSaved: (text: string, revision: string) => void;
}) {
  let input!: HTMLTextAreaElement, painted!: HTMLPreElement;
  const start = props.text.replace(/\r\n/g, "\n");
  let saved = start, revision = props.revision;
  let spans: readonly (readonly SyntaxSpan[])[] = [];
  let unpaint: (() => void) | undefined;
  let saveTimer = 0, colorTimer = 0, gone = false;
  let saving: Promise<void> | null = null;

  // ── Paint ───────────────────────────────────────────────────────────

  /** The trailing space gives a last empty line its height, as the textarea has it. */
  function paint() {
    unpaint?.();
    unpaint = paintSyntaxBlock(painted, input.value + " ", spans);
  }
  async function color() {
    const text = input.value;
    const next = text.length > COLOR_LIMIT ? null : await highlightLines(text, props.path);
    if (gone || text !== input.value) return;
    spans = next ?? [];
    paint();
  }

  // ── Save ────────────────────────────────────────────────────────────

  const save = () => { void flush().catch(() => {}); };

  /** Writes until the file holds what is typed. Rejects when it cannot. */
  function flush(): Promise<void> {
    clearTimeout(saveTimer);
    return saving ??= write().finally(() => { saving = null; });
  }
  async function write() {
    while (input.value !== saved) {
      const text = input.value;
      try {
        revision = await writeText(props.path, revision, text);
      } catch (error) {
        refused(String(error), text);
        throw error;
      }
      saved = text;
      props.onSaved(text, revision);
    }
  }
  function refused(why: string, text: string) {
    postNotice({
      slot: "global", id: "text-editor", tone: "error", summary: "저장하지 못했어요.", detail: WHY[why] ?? "파일을 저장하지 못했어요.",
      action: why === "CHANGED"
        ? { label: "내 내용으로 저장", run: () => void previewPath(props.path, null).then(found => {
          if (found?.revision) { revision = found.revision; save(); }
        }).catch(() => {}) }
        : { label: "내용 복사", run: () => void navigator.clipboard?.writeText(text).catch(() => {}) },
    });
  }

  // ── Input ───────────────────────────────────────────────────────────

  function typed() {
    // Last colors on the new text at once; fresh ones a moment later.
    paint();
    clearTimeout(colorTimer);
    colorTimer = window.setTimeout(() => void color(), COLOR_MS);
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(save, PAUSE_MS);
  }
  function key(e: KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.code !== "KeyS") return;
    e.preventDefault();
    e.stopPropagation();
    save();
  }

  /** Puts the caret at the start of `line` and centers it, measured on the painted copy. */
  function goTo(line: number) {
    let at = 0;
    for (let n = 1; n < line; n++) {
      const end = start.indexOf("\n", at);
      if (end === -1) break;
      at = end + 1;
    }
    if (at === 0) return;
    input.setSelectionRange(at, at);
    const node = painted.firstChild;
    if (!node) return;
    const range = document.createRange();
    range.setStart(node, Math.min(at, node.textContent!.length));
    const top = range.getBoundingClientRect().top, pane = input.closest(`.${css.scroller}`)!;
    const box = pane.getBoundingClientRect();
    pane.scrollTop += top - box.top - box.height / 2;
  }

  onSettled(() => {
    input.value = start;
    paint();
    void color();
    goTo(props.line);
    const stopExit = beforePageExit(flush);
    return () => {
      save();
      gone = true;
      clearTimeout(colorTimer);
      unpaint?.();
      stopExit();
    };
  });

  return <div class={css.scroller} data-text-region="">
    <div class={css.stack}>
      <pre ref={node => { painted = node; }} class={css.painted} aria-hidden="true" />
      <textarea ref={node => { input = node; }} class={css.input} aria-label="파일 내용"
        spellcheck={false} autocapitalize="off" autocomplete="off" wrap="soft"
        onInput={typed} onKeyDown={key} onBlur={save} />
    </div>
  </div>;
}
