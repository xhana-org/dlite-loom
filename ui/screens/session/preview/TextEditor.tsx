import { createSignal, onSettled, Show } from "solid-js";
import { findCode, type CodeFound, type CodeQuery } from "../../../services/code";
import { previewPath, writeText } from "../../../services/files";
import { watchStatus } from "../../../services/host";
import { highlightLines, type SyntaxSpan } from "../../../shared/codeHighlight";
import { clearNotice, postNotice } from "../../../shared/interactions/notices";
import { beforePageExit } from "../../../shared/state/pageExit";
import { paintSyntaxBlock } from "../../../shared/syntaxHighlightDom";
import { CodeJump, placeOf, type JumpAsk } from "./CodeJump";
import * as css from "./TextEditor.css";

/** A pause in typing this long saves, and colors what was typed. */
const PAUSE_MS = 1000;
/** A longer text stays plain. */
const COLOR_LIMIT = 256 * 1024;
/** Extra lines highlighted above and below the viewport on long files. */
const HIGHLIGHT_BUFFER = 80;
/** The page growing by more than this (px) is a phone's keyboard going down. */
const KEYBOARD = 120;
/** Definition tiers near enough to the place asked from that the only one of them is the answer. */
const NEAR = new Set(["local", "file", "imported"]);

const WHY: Record<string, string> = {
  CHANGED: "파일이 그사이 다른 내용으로 바뀌었어요.",
  WRITE: "파일에 쓸 수 없어요.",
  path: "파일을 찾을 수 없어요.",
  large: "파일이 너무 커요.",
  DENIED: "이 기기에는 파일을 고칠 권한이 없어요.",
  OFFLINE: "연결이 끊겨 있어요. 이 파일을 열어 두면 다시 연결될 때 저장해요.",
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
  /** Shows `file` at `line` (from 0), remembering this one at `here`; what code navigation found. */
  onJump?: (file: string, line: number, here: number) => void;
  /** Goes back to what was shown before the last jump. */
  onBack?: () => void;
}) {
  let input!: HTMLTextAreaElement, painted!: HTMLPreElement, stack!: HTMLDivElement, scroller!: HTMLDivElement;
  let composing = false;
  const [list, setList] = createSignal<{ ask: JumpAsk; query: CodeQuery; found: CodeFound | null } | null>(null);
  const start = props.text.replace(/\r\n/g, "\n");
  let saved = start, revision = props.revision;
  let spans: readonly (readonly SyntaxSpan[])[] = [];
  /** The text `spans` were asked for. */
  let colored: string | null = null;
  let paintedRange: readonly [number, number] | null = null;
  let unpaint: (() => void) | undefined;
  let saveTimer = 0, scrollFrame = 0, gone = false, coloring = false;
  let saving: Promise<void> | null = null;
  /** A text sent whose answer never came: the file may have it or not, so it goes again before anything newer. */
  let unsure: string | null = null;
  let stopKeyboardWatch: (() => void) | undefined;

  // ── Paint ───────────────────────────────────────────────────────────

  /** Approximate 0-based line range visible in `scroller` (undefined for short files). */
  function visibleBounds(): readonly [number, number] | undefined {
    const total = spans.length;
    if (total <= HIGHLIGHT_BUFFER * 3) return undefined;
    const h = scroller.scrollHeight;
    if (h <= 0) return [0, Math.min(total, HIGHLIGHT_BUFFER * 2)];
    const top = Math.floor((scroller.scrollTop / h) * total);
    const bottom = Math.ceil(((scroller.scrollTop + scroller.clientHeight) / h) * total);
    return [Math.max(0, top), Math.min(total, bottom)];
  }
  /** The trailing space gives a last empty line its height, as the textarea has it. */
  function paint() {
    unpaint?.();
    const bounds = visibleBounds();
    const range = bounds
      ? [Math.max(0, bounds[0] - HIGHLIGHT_BUFFER), Math.min(spans.length, bounds[1] + HIGHLIGHT_BUFFER)] as const
      : undefined;
    paintedRange = range ?? null;
    unpaint = paintSyntaxBlock(painted, input.value + " ", spans, range);
  }
  function onScroll() {
    if (scrollFrame || spans.length <= HIGHLIGHT_BUFFER * 3) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      if (gone) return;
      const bounds = visibleBounds();
      if (!bounds || !paintedRange) return;
      const margin = HIGHLIGHT_BUFFER >> 1;
      if (bounds[0] >= paintedRange[0] + margin && bounds[1] <= paintedRange[1] - margin) return;
      if (bounds[0] === 0 && paintedRange[0] === 0 && bounds[1] <= paintedRange[1] - margin) return;
      if (bounds[1] === spans.length && paintedRange[1] === spans.length && bounds[0] >= paintedRange[0] + margin) return;
      paint();
    });
  }
  /** The whole text goes to the host for it: never while typing, and one ask at a time. */
  async function color() {
    const text = input.value;
    if (coloring || gone || text === colored) return;
    coloring = true;
    const next = text.length > COLOR_LIMIT ? null : await highlightLines(text, props.path);
    coloring = false;
    if (gone) return;
    if (text === input.value) {
      spans = next ?? [];
      colored = next && text;
      paint();
    } else if (input.value === saved) void color();
  }
  /** Lines typed in or taken out move the colors below them along. */
  function shiftColors() {
    if (!spans.length) return;
    const more = input.value.split("\n").length - spans.length;
    if (!more) return;
    const at = caret().line + 1, next = [...spans];
    if (more > 0) next.splice(at - more, 0, ...Array.from({ length: more }, () => []));
    else next.splice(at, -more);
    spans = next;
  }

  // ── Mobile keyboard dismiss ─────────────────────────────────────────

  function watchKeyboard() {
    stopKeyboardWatch?.();
    const view = window.visualViewport;
    if (!view) return;
    let { width, height } = view;
    const resized = () => {
      if (view.width === width && view.height - height > KEYBOARD) input.blur();
      ({ width, height } = view);
    };
    view.addEventListener("resize", resized);
    stopKeyboardWatch = () => {
      view.removeEventListener("resize", resized);
      stopKeyboardWatch = undefined;
    };
  }
  function blurred() {
    stopKeyboardWatch?.();
    save();
  }

  // ── Save ────────────────────────────────────────────────────────────

  const save = () => { void flush().catch(() => {}); };

  /** Writes until the file holds what is typed. Rejects when it cannot. */
  function flush(): Promise<void> {
    clearTimeout(saveTimer);
    return saving ??= write().finally(() => { saving = null; void color(); });
  }
  async function write() {
    while (unsure !== null || input.value !== saved) {
      const text = unsure ?? input.value;
      try {
        revision = await writeText(props.path, revision, text);
      } catch (error) {
        unsure = error === "OFFLINE" || error === "UNCONFIRMED" ? text : null;
        refused(String(error), input.value);
        throw error;
      }
      unsure = null;
      saved = text;
      props.onSaved(text, revision);
    }
    clearNotice("global", undefined, "text-editor");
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
    // Last colors on the new text; fresh ones with the save.
    shiftColors();
    paint();
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(save, PAUSE_MS);
  }
  function key(e: KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.code !== "KeyS") return;
    e.preventDefault();
    e.stopPropagation();
    save();
  }

  // ── Code navigation: beside editing, never during a composition ─────────

  /** The caret's line and UTF-16 column, from 0. */
  function caret() {
    const before = input.value.slice(0, input.selectionStart);
    return { line: before.split("\n").length - 1, column: before.length - (before.lastIndexOf("\n") + 1) };
  }
  /** Where on the screen the caret is, measured on the painted copy. */
  function caretBox() {
    const node = painted.firstChild;
    if (!node) return { x: 0, y: 0 };
    const range = document.createRange();
    range.setStart(node, Math.min(input.selectionStart, node.textContent!.length));
    const box = range.getBoundingClientRect();
    return { x: box.left, y: box.bottom };
  }
  /** One definition opens at once, and so does the first when it is the only one of a near tier (`local`, `file`,
   * `imported`); anything else is listed. What is typed is in the file before another opens. */
  async function lookUp(query: CodeQuery, at: { x: number; y: number } = caretBox()) {
    const { line, column } = caret();
    const ask = { path: props.path, line, column, ...at };
    const found = query === "definition" ? await findCode(query, props.path, line, column).catch(() => null) : null;
    if (gone) return;
    const [first, second] = found?.hits ?? [];
    const only = first && (!second || (NEAR.has(first.tier) && second.tier !== first.tier)) ? first : null;
    if (found && only) jump(placeOf(found, only), only.line);
    else setList(() => ({ ask, query, found }));
  }
  function jump(file: string, line: number) {
    setList(() => null);
    const here = caret().line;
    void flush().catch(() => {}).then(() => props.onJump?.(file, line, here));
  }
  function navKey(e: KeyboardEvent) {
    if (e.isComposing || composing) return;
    if (e.key === "F12" && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      void lookUp(e.shiftKey ? "references" : e.altKey ? "implementations" : "definition");
    } else if (e.key === "ArrowLeft" && e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey && props.onBack) {
      e.preventDefault();
      props.onBack();
    }
  }
  function navClick(e: MouseEvent) {
    if (composing || !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    void lookUp(e.shiftKey ? "references" : e.altKey ? "implementations" : "definition", { x: e.clientX, y: e.clientY });
  }
  /** The mouse's back button. */
  function navAux(e: MouseEvent) {
    if (e.button !== 3 || !props.onBack) return;
    e.preventDefault();
    props.onBack();
  }
  /** The line shown lit for a moment, where a jump opened. */
  function flash(top: number, height: number) {
    const mark = document.createElement("div");
    mark.className = css.flash;
    mark.style.top = `${top - stack.getBoundingClientRect().top}px`;
    mark.style.height = `${height}px`;
    mark.addEventListener("animationend", () => mark.remove());
    stack.append(mark);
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
    const rect = range.getBoundingClientRect(), pane = input.closest(`.${css.scroller}`)!;
    const box = pane.getBoundingClientRect();
    pane.scrollTop += rect.top - box.top - box.height / 2;
    flash(range.getBoundingClientRect().top, rect.height);
  }

  onSettled(() => {
    input.value = start;
    paint();
    void color();
    goTo(props.line);
    scroller.addEventListener("scroll", onScroll, { passive: true });
    const stopExit = beforePageExit(flush);
    const stopLink = watchStatus(({ link }) => { if (link === "open" && (unsure !== null || input.value !== saved)) save(); });
    return () => {
      stopKeyboardWatch?.();
      scroller.removeEventListener("scroll", onScroll);
      if (scrollFrame) cancelAnimationFrame(scrollFrame);
      save();
      gone = true;
      unpaint?.();
      stopExit();
      stopLink();
    };
  });

  return <div ref={node => { scroller = node; }} class={css.scroller} data-text-region="">
    <div ref={node => { stack = node; }} class={css.stack}>
      <pre ref={node => { painted = node; }} class={css.painted} aria-hidden="true" />
      <textarea ref={node => { input = node; }} class={css.input} aria-label="파일 내용" data-pull-through=""
        autocapitalize="off" autocomplete="off" wrap="soft"
        onInput={typed} onKeyDown={e => { key(e); navKey(e); }} onFocus={watchKeyboard} onBlur={blurred}
        onCompositionStart={() => { composing = true; }} onCompositionEnd={() => { composing = false; }}
        onClick={navClick} onAuxClick={navAux}
        onMouseMove={e => { if (e.ctrlKey || e.metaKey) stack.dataset.jump = ""; else delete stack.dataset.jump; }}
        onMouseLeave={() => { delete stack.dataset.jump; }} />
    </div>
    <Show when={list()}>{open =>
      <CodeJump ask={open().ask} query={open().query} found={open().found}
        onPick={(file, line) => jump(file, line)} onClose={() => { setList(() => null); input.focus({ preventScroll: true }); }} />}
    </Show>
  </div>;
}
