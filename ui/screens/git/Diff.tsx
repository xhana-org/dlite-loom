import ChevronRight from "@lucide/solid/icons/chevron-right";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { GitHunk, GitLine, GitPatch } from "../../services/git";
import { highlightLines, type ThemedToken } from "../../shared/codeHighlight";
import * as css from "./Diff.css";

type Tokens = ThemedToken[] | null;
/** One line as drawn: the git line and its syntax tokens. */
type Drawn = { line:GitLine; tokens:Tokens };
/** A side-by-side row: the old side on the left, the new side on the right; either may be blank. */
type Pair = { left:Drawn|null; right:Drawn|null };

const SIGN = { context:"", added:"+", removed:"−", "no-newline":"" } as const;

/** Highlights the old and the new side apart, so each side reads as code, then hands every line its tokens. */
function useTokens(patch:()=>GitPatch, path:()=>string) {
  const [sides,setSides] = createSignal<{old:ThemedToken[][]; new:ThemedToken[][]}|null>(null);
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
  /** Per hunk, per line: its tokens (null until highlighted, or for a language Shiki lacks). */
  return createMemo(()=>{
    const s = sides();
    let o = 0, n = 0;
    return patch().hunks.map(h=>h.lines.map((l):Drawn=>{
      if(l.kind==="context"){ o++; return { line:l, tokens:s?.new[n++] ?? null }; }
      if(l.kind==="removed")return { line:l, tokens:s?.old[o++] ?? null };
      if(l.kind==="added")return { line:l, tokens:s?.new[n++] ?? null };
      return { line:l, tokens:null };
    }));
  });
}

/** Removed lines face the added lines that replace them; context lines face themselves. */
function pairs(lines:Drawn[]): Pair[] {
  const rows:Pair[] = [];
  let removed:Drawn[] = [], added:Drawn[] = [];
  const flush = () => {
    for(let i=0;i<Math.max(removed.length,added.length);i++)rows.push({ left:removed[i] ?? null, right:added[i] ?? null });
    removed = []; added = [];
  };
  for(const d of lines){
    if(d.line.kind==="removed"){ if(added.length)flush(); removed.push(d); }
    else if(d.line.kind==="added")added.push(d);
    else { flush(); rows.push(d.line.kind==="context" ? { left:d, right:d } : { left:null, right:d }); }
  }
  flush();
  return rows;
}

function Code(props:{drawn:Drawn}) {
  return <span class={css.text}>
    {props.drawn.line.kind==="no-newline" ? <span class={css.muted}>파일 끝에 줄바꿈 없음</span> :
      <Show when={props.drawn.tokens} fallback={props.drawn.line.text || " "}>{tokens=>
        <For each={tokens()} keyed={false}>{t=><span data-syntax={t().color}>{t().content}</span>}</For>}
      </Show>}
  </span>;
}

/** A file's patch: unified on narrow screens, side by side when `split`; each hunk folds on its header. */
export function Diff(props:{patch:GitPatch; path:string; split:boolean}) {
  const drawn = useTokens(()=>props.patch, ()=>props.path);
  const [folded,setFolded] = createSignal<number[]>([]);
  const fold = (i:number) => setFolded(list=>list.includes(i) ? list.filter(x=>x!==i) : [...list,i]);

  return <div class={css.diff} data-split={props.split ? "yes" : undefined}>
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
          <Show when={props.split} fallback={
            <For each={lines()} keyed={false}>{d=>
              <div class={css.row} data-kind={d().line.kind}>
                <span class={css.number}>{d().line.old ?? ""}</span>
                <span class={css.number}>{d().line.new ?? ""}</span>
                <span class={css.sign}>{SIGN[d().line.kind]}</span>
                <Code drawn={d()}/>
              </div>}
            </For>}>
            <For each={pairs(lines())} keyed={false}>{p=><div class={css.pair}>
              <Side drawn={p().left} number={p().left?.line.old ?? null}/>
              <Side drawn={p().right} number={p().right?.line.new ?? null}/>
            </div>}</For>
          </Show>
        </Show>
      </>;
    }}</For>
    <Show when={props.patch.truncated}><div class={css.note}>너무 길어서 앞부분만 보여요.</div></Show>
  </div>;
}

function Side(props:{drawn:Drawn|null; number:number|null}) {
  return <div class={css.side} data-kind={props.drawn?.line.kind ?? "blank"}>
    <span class={css.number}>{props.number ?? ""}</span>
    <span class={css.sign}>{props.drawn ? SIGN[props.drawn.line.kind] : ""}</span>
    <Show when={props.drawn} fallback={<span class={css.text}/>}>{d=><Code drawn={d()}/>}</Show>
  </div>;
}

const range = (h:GitHunk) => "−" + h.old_start + "," + h.old_lines + " +" + h.new_start + "," + h.new_lines;
