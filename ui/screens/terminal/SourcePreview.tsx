import { animation } from "../../shared/tokens/theme.css";
import { shouldReduceMotion } from "../../shared/state/settings";
import { createSignal, For, onSettled, Show } from "solid-js";
import type { SourcePreview } from "../../services/terminal";
import * as css from "./SourcePreview.css";

export function SourceDialog(props:{source:SourcePreview; close:()=>void}){
  let dialog!:HTMLDialogElement;
  let body!:HTMLDivElement;
  const file=props.source;
  const lines=file.text.split(/\r?\n/);
  const [at,setAt]=createSignal(Math.min(lines.length,file.line));
  const first=()=>Math.max(0,at()-101);
  function center(){
    const current=body.querySelector<HTMLElement>("[data-current=yes]");
    if(!current)return;
    const pane=body.getBoundingClientRect();
    const row=current.getBoundingClientRect();
    body.scrollTop+=row.top-pane.top-(pane.height-row.height)/2;
    const mark=current.querySelector("mark")?.getBoundingClientRect();
    if(mark)body.scrollLeft+=mark.left-pane.left-pane.width/2;
  }
  function move(delta:number){
    setAt(n=>Math.max(1,Math.min(lines.length,n+delta)));
    requestAnimationFrame(center);
  }
  onSettled(()=>{
    dialog.showModal();
    center();
    if(!shouldReduceMotion()){
      dialog.animate([{opacity:0,transform:"translateY(-10px)"},{opacity:1,transform:"translateY(0)"}],
        {...animation.enter});
    }
    return ()=>dialog.close();
  });
  return <dialog class={css.dialog} ref={dialog} aria-label="소스 미리보기" onCancel={e=>{e.preventDefault();props.close()}}>
    <header>
      <strong>파일 미리보기</strong>
      <span data-tip={file.path}>{file.path}</span>
      <button onClick={props.close} aria-label="미리보기 닫기">닫기 ×</button>
    </header>
    <div ref={body} class={css.code} tabindex={0}>
      <For each={lines.slice(first(),at()+100)} keyed={false}>{(line,i)=>{
        const n=()=>first()+i+1;
        const chars=()=>Array.from(line());
        const col=()=>Math.min(chars().length,(file.column??1)-1);
        return <div data-current={n()===file.line?"yes":"no"} data-line={n()}>
          <Show when={n()===file.line&&file.column} fallback={line()}>
            {chars().slice(0,col()).join("")}<mark>{chars()[col()]??" "}</mark>{chars().slice(col()+1).join("")}
          </Show>
        </div>;
      }}</For>
    </div>
    <footer>
      <button disabled={first()===0} onClick={()=>move(-150)}>이전</button>
      <button disabled={at()+100>=lines.length} onClick={()=>move(150)}>다음</button>
      <span>{first()+1}–{Math.min(lines.length,at()+100)} / {lines.length}줄</span>
      <span>{file.line>lines.length?"지정한 줄이 없습니다":file.line+"행"+(file.column?" "+file.column+"열":"")}</span>
    </footer>
  </dialog>;
}
