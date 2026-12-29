import ChevronRight from "@lucide/solid/icons/chevron-right";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { GitHunk, GitLine, GitPatch } from "../../services/git";
import { highlightLines, type SyntaxSpan } from "../codeHighlight";
import { canPullFrom, followHorizontalDrag, framePull, settlesOpen } from "../interactions/horizontalPull";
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

/** A file's unified vertical patch; each hunk folds on its header. On compact screens, line numbers slide in from the right on left-swipe. */
export function Diff(props:{patch:GitPatch; path:string}) {
  const drawn = useSpans(()=>props.patch, ()=>props.path);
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
          <For each={lines()} keyed={false}>{d=>
            <div class={css.row} data-kind={d().line.kind}>
              <span class={css.gutter} data-diff-gutter="">
                <span class={css.number}>{d().line.old ?? ""}</span>
                <span class={css.number}>{d().line.new ?? ""}</span>
              </span>
              <span class={css.sign}>{SIGN[d().line.kind]}</span>
              <Code drawn={d()}/>
            </div>}
          </For>
        </Show>
      </>;
    }}</For>
    <Show when={props.patch.truncated}><div class={css.note}>너무 길어서 앞부분만 보여요.</div></Show>
  </div>;
}

const range = (h:GitHunk) => "−" + h.old_start + "," + h.old_lines + " +" + h.new_start + "," + h.new_lines;
