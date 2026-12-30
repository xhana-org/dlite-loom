import ChevronRight from "@lucide/solid/icons/chevron-right";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { GitHunk, GitLine, GitPatch } from "../../services/git";
import { highlightLines, type SyntaxSpan } from "../codeHighlight";
import { canPullFrom, followHorizontalDrag, framePull, settlesOpen } from "../interactions/horizontalPull";
import { postNotice } from "../interactions/notices";
import { paintSyntaxLine } from "../syntaxHighlightDom";
import { responsive } from "../tokens/responsive";
import * as css from "./Diff.css";

type Spans = SyntaxSpan[] | null;
/** One line as drawn: the git line and its syntax spans. */
type Drawn = { line:GitLine; spans:Spans };

const SIGN = { context:"", added:"+", removed:"−", "no-newline":"" } as const;

/** Highlights the old and the new side apart, so each side reads as code, then hands every line its spans. */
function useSpans(patch:()=>GitPatch, path:()=>string) {
  const [sides,setSides] = createSignal<{old:SyntaxSpan[][]; new:SyntaxSpan[][]}|null>(null);
  const texts = createMemo(()=>{
    const old:string[] = [], next:string[] = [];
    for(const h of patch().hunks)for(const l of h.lines){
      if(l.kind==="context"){ old.push(l.text); next.push(l.text); }
      else if(l.kind==="removed")old.push(l.text);
      else if(l.kind==="added")next.push(l.text);
    }
    return { old:old.join("\n"), new:next.join("\n") };
  });
  createEffect(()=>[path(), texts()] as const, ([file, {old, new:next}])=>{
    let cancelled = false;
    void Promise.all([highlightLines(old,file), highlightLines(next,file)]).then(([o,n])=>{
      if(!cancelled)setSides(()=>o || n ? { old:o ?? [], new:n ?? [] } : null);
    });
    return ()=>{ cancelled = true; };
  });
  /** Per hunk, per line: its syntax spans (null until highlighted, or for a language without grammar). */
  return createMemo(()=>{
    const s = sides();
    let o = 0, n = 0;
    return patch().hunks.map(h=>h.lines.map((l):Drawn=>{
      if(l.kind==="context"){ o++; return { line:l, spans:s?.new[n++] ?? null }; }
      if(l.kind==="removed")return { line:l, spans:s?.old[o++] ?? null };
      if(l.kind==="added")return { line:l, spans:s?.new[n++] ?? null };
      return { line:l, spans:null };
    }));
  });
}

function SyntaxLine(props:{text:string; spans:Spans}) {
  let el!: HTMLSpanElement;
  createEffect(() => [props.text, props.spans] as const, ([text, spans]) => {
    return paintSyntaxLine(el, text, spans);
  });
  return <span ref={node => { el = node; }} class={css.text} />;
}

function Code(props:{drawn:Drawn}) {
  return <Show
    when={props.drawn.line.kind==="no-newline"}
    fallback={<SyntaxLine text={props.drawn.line.text} spans={props.drawn.spans} />}
  >
    <span class={css.text}><span class={css.muted}>파일 끝에 줄바꿈 없음</span></span>
  </Show>;
}

const EDIT_FAILED: Record<string, string> = {
  CHANGED: "파일의 그 줄이 그사이 바뀌었어요.",
  WRITE: "파일에 쓸 수 없어요.",
  path: "파일을 찾을 수 없어요.",
  large: "파일이 너무 커요.",
  DENIED: "이 기기에는 파일을 고칠 권한이 없어요.",
  OFFLINE: "연결이 끊겨 있어요.",
};

/** Where a click fell in a line's text, in characters; past the end when not in it. */
function caretAt(row:HTMLElement, e:MouseEvent) {
  const text = row.querySelector(`.${css.text}`);
  const pos = document.caretPositionFromPoint?.(e.clientX, e.clientY);
  const old = pos ? null : document.caretRangeFromPoint?.(e.clientX, e.clientY);
  const [node, offset] = pos ? [pos.offsetNode, pos.offset] : old ? [old.startContainer, old.startOffset] : [null, 0];
  if (!text || !node || !text.contains(node)) return Infinity;
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(node, offset);
  return range.toString().length;
}

/** One line typed into; done with it on leaving, and Escape takes back what was typed. */
function LineEdit(props:{text:string; caret:number; onDone:(next:string)=>void}) {
  let input!: HTMLTextAreaElement, cancelled = false;
  const fit = () => { input.style.height = "auto"; input.style.height = input.scrollHeight + "px"; };
  onSettled(() => {
    input.value = props.text;
    fit();
    const at = Math.min(props.caret, props.text.length);
    input.focus({ preventScroll: true });
    input.setSelectionRange(at, at);
  });
  function key(e:KeyboardEvent) {
    if (e.key === "Escape") { cancelled = true; input.blur(); }
    else if ((e.ctrlKey || e.metaKey) && e.code === "KeyS") { e.preventDefault(); input.blur(); }
  }
  return <textarea ref={node => { input = node; }} class={css.edit} rows={1} spellcheck={false} autocapitalize="off"
    aria-label="줄 고치기" onInput={fit} onKeyDown={key}
    onBlur={() => props.onDone(cancelled ? props.text : input.value)} />;
}

/** What was typed into a line, shown until the patch is read again; `shifts` when it added or took lines. */
type Typed = { line:number; text:string; shifts:boolean };

/**
 * A file's unified vertical patch; each hunk folds on its header. On compact screens, line numbers slide in from the right on left-swipe.
 * With `edit`, a click on a line the file has now (not a removed one) types into it, and leaving it hands the change to `edit`.
 */
export function Diff(props:{
  patch:GitPatch; path:string;
  /** Puts `next` in place of `old`, the file's lines from `line` (1-based); rejects with a host error code. */
  edit?:(line:number, old:string, next:string)=>Promise<unknown>;
}) {
  const drawn = useSpans(()=>props.patch, ()=>props.path);
  const [editing,setEditing] = createSignal<{hunk:number; index:number; caret:number}|null>(null);
  const [typed,setTyped] = createSignal<Record<string, Typed>>({});
  createEffect(()=>props.patch, ()=>{ setTyped(()=>({})); });

  /** A line below one that added or took lines has another number in the file by now, until the patch is read again. */
  const stale = (line:number) => Object.values(typed()).some(t => t.shifts && t.line < line);

  function begin(e:MouseEvent, hunk:number, index:number) {
    if (!getSelection()?.isCollapsed) return;
    setEditing(()=>({ hunk, index, caret:caretAt(e.currentTarget as HTMLElement, e) }));
  }
  function finish(key:string, line:number, old:string, next:string) {
    setEditing(()=>null);
    if (next === old || !props.edit) return;
    setTyped(all => ({ ...all, [key]: { line, text:next, shifts:next.split("\n").length !== old.split("\n").length } }));
    props.edit(line, old, next).catch(error => {
      setTyped(all => { const rest = { ...all }; delete rest[key]; return rest; });
      postNotice({
        slot: "global", id: "diff-edit", tone: "error", summary: "줄을 고치지 못했어요.",
        detail: EDIT_FAILED[String(error)] ?? "파일을 저장하지 못했어요.",
        action: { label: "내용 복사", run: () => void navigator.clipboard?.writeText(next).catch(() => {}) },
      });
    });
  }
  const [folded,setFolded] = createSignal<number[]>([]);
  const [numsOpen,setNumsOpen] = createSignal(false);
  const fold = (i:number) => setFolded(list=>list.includes(i) ? list.filter(x=>x!==i) : [...list,i]);

  let rootEl!: HTMLDivElement;
  const slide = framePull();
  onSettled(() => () => slide.cancel());
  let drag: ReturnType<typeof followHorizontalDrag> | undefined;

  /** A memo, so a refreshed patch of the same file keeps the line numbers open. */
  const path = createMemo(() => props.path, { name: "Diff.path" });
  createEffect(path, () => { setNumsOpen(() => false); });

  function endDrag(e: TouchEvent) {
    drag?.end(e);
    drag = undefined;
  }

  function beginDrag(e: TouchEvent) {
    endDrag(e);
    if (!window.matchMedia(responsive.compact).matches) return;
    if (!canPullFrom(e, rootEl, { allowButtons: true })) return;
    const isOpen = numsOpen();
    let width = 0, start = 0, progress = 0;
    const paint = () => {
      rootEl.style.setProperty("--diff-nums-shift", `${(1 - progress) * width}px`);
    };
    drag = followHorizontalDrag(e, isOpen ? 1 : -1, {
      move(offset) {
        if (!width) {
          const sample = rootEl.querySelector<HTMLElement>("[data-diff-gutter]");
          width = sample?.offsetWidth || 60;
          start = isOpen ? 1 : 0;
          rootEl.dataset.numsSliding = "";
        }
        progress = Math.min(1, Math.max(0, start - offset / width));
        slide.schedule(paint);
      },
      release(speed) {
        slide.cancel();
        delete rootEl.dataset.numsSliding;
        rootEl.style.removeProperty("--diff-nums-shift");
        setNumsOpen(() => settlesOpen(progress, -speed));
      },
    });
  }

  return <div
    ref={el => { rootEl = el; }}
    class={css.diff}
    data-nums-open={numsOpen() ? "" : undefined}
    data-gesture={numsOpen() ? "" : undefined}
    onTouchStart={beginDrag}
    onTouchMove={e => drag?.move(e)}
    onTouchEnd={endDrag}
    onTouchCancel={endDrag}
  >
    <For each={props.patch.hunks} keyed={false} fallback={<div class={css.note}>보여줄 줄이 없어요.</div>}>{(h,i)=>{
      const open = () => !folded().includes(i);
      const lines = () => drawn()[i] ?? [];
      return <>
        <button type="button" class={css.hunk} aria-expanded={open() ? "true" : "false"} onClick={()=>fold(i)}>
          <ChevronRight class={css.chevron} aria-hidden="true"/>
          <span class={css.range}>{range(h())}</span>
          <span class={css.section}>{h().section}</span>
        </button>
        <Show when={open()}>
          <For each={lines()} keyed={false}>{(d,n)=>{
            const key = i + ":" + n;
            const mine = () => typed()[key];
            const shown = ():Drawn => { const t = mine(); return t ? { line:{ ...d().line, text:t.text }, spans:null } : d(); };
            const isEditing = () => { const at = editing(); return at?.hunk === i && at.index === n; };
            const editable = () => {
              const { kind, new:line } = d().line;
              return !!props.edit && line !== null && (kind === "context" || kind === "added") && (!!mine() || !stale(line));
            };
            return <div class={css.row} data-kind={d().line.kind}
              data-editable={editable() && !isEditing() ? "" : undefined} data-editing={isEditing() ? "" : undefined}
              onClick={e => { if (editable() && !isEditing()) begin(e, i, n); }}>
              <span class={css.gutter} data-diff-gutter="">
                <span class={css.number}>{d().line.old ?? ""}</span>
                <span class={css.number}>{d().line.new ?? ""}</span>
              </span>
              <span class={css.sign}>{SIGN[d().line.kind]}</span>
              <Show when={isEditing() ? editing() : null} fallback={<Code drawn={shown()}/>}>{at =>
                <LineEdit text={shown().line.text} caret={at().caret}
                  onDone={next => finish(key, d().line.new!, shown().line.text, next)} />}
              </Show>
            </div>;
          }}
          </For>
        </Show>
      </>;
    }}</For>
    <Show when={props.patch.truncated}><div class={css.note}>너무 길어서 앞부분만 보여요.</div></Show>
  </div>;
}

const range = (h:GitHunk) => "−" + h.old_start + "," + h.old_lines + " +" + h.new_start + "," + h.new_lines;
