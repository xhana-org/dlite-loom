import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { native, watchDropZone, type Point } from "../../../services/external";
import { SourceDialog } from "./SourcePreview";
import { Markdown } from "./Markdown";
import { AgentPicker } from "./AgentPicker";
import { openNewChat } from "./newChat";
import type { ChatModel } from "../interactions/dialogs";
import { dropText, onWake, openTarget, type SourcePreview, readActivity, readChat, readFrame, rest, send, start, type Block, type Call, type ChatCursor, type ChatView, type Entry, type Frame, type Turn, type Input, type Row, type Run } from "../../../services/terminal";
import * as css from "./Terminal.css";
import { loadSettings, onSettingsChanged, type SettingValues } from "../../../services/settings";
import { openMenu } from "../interactions/contextMenu";
import { buildTerminalMenu } from "../interactions/menus";

const graphemes=new Intl.Segmenter(undefined,{granularity:"grapheme"});
// The backend gives wide characters runs of their own. On a fixed grid each one gets exactly two
// cells, since fallback fonts draw Hangul and other wide glyphs at their own widths.
function wideCells(run:Run){
  const cells=Array.from(graphemes.segment(run.text),s=>s.segment);
  return cells.length&&cells.length*2===run.width?cells:null;
}

// `trim` drops the leading blanks too: a status row's indent only places it on the terminal grid.
function Line(props:{row:Row; fixed:boolean; trim?:boolean}) {
  const visibleRuns=createMemo(()=>{
    let runs=props.row.runs;
    if(props.fixed)return runs;
    let end=runs.length;
    while(end&&!runs[end-1]!.text.trimEnd())end--;
    let start=0;
    if(props.trim)while(start<end&&!runs[start]!.text.trim())start++;
    runs=runs.slice(start,end);
    if(props.trim&&runs[0])runs=[{...runs[0],text:runs[0].text.trimStart()},...runs.slice(1)];
    return runs;
  });
  return <For each={visibleRuns()}  keyed={false}>{(run,i) =>
    <span data-run={i} title={run().link ?? undefined} data-link={run().link??undefined}
      role={run().link?"link":undefined} tabindex={run().link?0:undefined} style={{
      display:props.fixed?"inline-block":"inline",
      width:props.fixed?run().width+"ch":undefined,
      color:run().fg, "background-color":!props.fixed||run().bg==="#16181d"?"transparent":run().bg,
      "font-weight":run().style&1?"bold":"normal",
      "font-style":run().style&2?"italic":"normal",
      "text-decoration":run().link||run().style&4?"underline":run().style&16?"line-through":"none",
      opacity:run().style&8?"0.65":"1",
    }}>{props.fixed&&wideCells(run())
      ?<For each={wideCells(run())!} keyed={false}>{cell=><span class={css.wide}>{cell()}</span>}</For>
      :!props.fixed&&i===visibleRuns().length-1&&(!props.row.wrap||run().text.endsWith("  "))
        ?run().text.trimEnd():run().text}</span>}
  </For>;
}

const labels = {
  input:"입력", prompt:"", flow:"", stack:"",
  note:"", progress:"", fixed:"", status:"", choice:"", surface:"터미널 화면", gap:"",
};
const activityLabels = {
  choice:"선택 대기", idle:"입력 대기", ended:"셸 종료", surface:"터미널 화면", prompt:"입력 대기",
  editing:"프롬프트", progress:"진행 표시", group:"출력", output:"출력",
};

/** An entry frozen from the logs alone: what was sent, a piece of the agent's answer (its own markdown) or one
 * tool call it made. Nothing here came from the terminal, so the window's width never shaped it. */
function Logged(props:{entry:Entry}){
  const [copied,setCopied]=createSignal(false);
  async function copyText(text:string){
    try{
      await navigator.clipboard.writeText(text);
      setCopied(()=>true);
      setTimeout(()=>setCopied(()=>false),1200);
    }catch{}
  }
  const call=()=>props.entry.call;
  return <Show when={!call()} fallback={
    <article data-kind="call">
      <details>
        <summary><span class={css.callName}>{call()!.name}</span> <span class={css.callSummary}>{call()!.detail.split("\n")[0]}</span></summary>
        <div class={css.calls}>
          <pre class={css.callText}>{call()!.detail}</pre>
          <Show when={call()!.output}>{output=><pre class={css.callText} data-output>{output()}</pre>}</Show>
        </div>
      </details>
    </article>}>
    <Show when={props.entry.text!=null} fallback={
      <article data-kind="input">
        <div class={css.label}>{labels.input}</div>
        <div class={css.content}>{props.entry.input?.text??""}</div>
      </article>}>
      <article data-kind="answer">
        <button class={css.copy} title="이 출력 복사" onClick={()=>void copyText(props.entry.text!)}>{copied()?"복사됨":"복사"}</button>
        <Markdown text={props.entry.text!}/>
      </article>
    </Show>
  </Show>;
}

/** `line` is the session line of the block's first row: the same before and after its turn freezes. `calls` are
 * what its turn did, shown under it once asked for. */
function Message(props:{block:Block; rows:Row[]; line:number; calls?:Call[]; reveal:(details:HTMLDetailsElement)=>void}) {
  function Fold(){
    let details!:HTMLDetailsElement;
    onSettled(()=>props.reveal(details));
    return <details ref={details}>
      <summary>{lines(props.block.start,props.block.heading_end,false)}</summary>
      <div class={css.children}>{lines(props.block.heading_end,props.block.end,false)}</div>
    </details>;
  }
  const kind=()=>props.block.kind;
  const fixed=()=>kind()==="choice"||kind()==="surface"||kind()==="fixed";
  const canFold=()=>kind()==="stack"&&props.block.heading_end<props.block.end;
  // Aligned rows (tables, box drawing) keep the terminal grid inside the prose.
  // A soft wrap joins rows only when the text ran to the edge, not when a TUI padded it.
  const joined=(row:Row)=>row.wrap&&!row.runs.map(r=>r.text).join("").endsWith("  ");
  const copyable=()=>kind()!=="input"&&kind()!=="choice"&&kind()!=="status"&&kind()!=="progress";
  const [copied,setCopied]=createSignal(false);
  // Copy the block's text with soft wraps joined, as the agent meant it.
  async function copyText(){
    const rows=props.rows.slice(props.block.start,props.block.end);
    const text=rows.map(row=>{
      const line=row.runs.map(r=>r.text).join("");
      return joined(row)?line:line.trimEnd()+"\n";
    }).join("").trimEnd();
    try{
      await navigator.clipboard.writeText(text);
      setCopied(()=>true);
      setTimeout(()=>setCopied(()=>false),1200);
    }catch{}
  }
  function gridRow(index:number,row:Row,cls:string){
    return <span data-source-row={index} class={cls}><Line row={row} fixed/></span>;
  }
  // The blank cells a TUI leaves after its text fill the row to the terminal's width; in a
  // table they would only widen the grid past the pane and add a scrollbar.
  function trimmed(row:Row):Row{
    const runs=row.runs.slice();
    while(runs.length){
      const run=runs[runs.length-1]!;
      if(run.bg!=="#16181d")break;
      const text=run.text.trimEnd();
      if(text){runs[runs.length-1]={...run,text,width:run.width-(run.text.length-text.length)};break;}
      runs.pop();
    }
    return {...row,runs};
  }
  // Consecutive aligned rows (a table, a box) share one grid, so a wide one scrolls as a
  // whole with a single scrollbar under it.
  function segments(start:number,end:number){
    const out:{start:number;end:number;grid:boolean}[]=[];
    // What the user typed is a message, not a table, even with spaces lined up in it.
    const aligned=(j:number)=>!!props.rows[j]?.aligned&&kind()!=="input"&&kind()!=="status";
    for(let j=start;j<end;j++){
      const last=out[out.length-1], grid=aligned(j);
      if(last&&last.grid&&grid)last.end=j+1;
      else out.push({start:j,end:j+1,grid});
    }
    return out;
  }
  function lines(start:number,end:number,mono:boolean){
    if(mono)return <For each={props.rows.slice(start,end)} keyed={false}>{(row,i)=>gridRow(start+i,row(),css.row)}</For>;
    return <For each={segments(start,end)} keyed={false}>{segment=>
      <Show when={segment().grid} fallback={
        <span data-source-row={segment().start}>
          <Line row={props.rows[segment().start]!} fixed={false} trim={kind()==="status"}/>
          <Show when={!joined(props.rows[segment().start]!)&&segment().start+1<end}><br/></Show>
        </span>}>
        <div class={css.grid}>
          <For each={props.rows.slice(segment().start,segment().end)} keyed={false}>{(row,i)=>
            gridRow(segment().start+i,trimmed(row()),css.aligned)}
          </For>
        </div>
      </Show>}
    </For>;
  }
  return <article data-kind={kind()} data-line={props.line} data-owner={props.block.owner??undefined}>
    <Show when={kind()!=="gap"}>
      <Show when={copyable()}>
        <button class={css.copy} title="이 출력 복사" onClick={copyText}>{copied()?"복사됨":"복사"}</button>
      </Show>
      <Show when={labels[kind()]}><div class={css.label}>{labels[kind()]}</div></Show>
      <Show when={canFold()} fallback={
        <div class={css.content}>{lines(props.block.start,props.block.end,fixed())}</div>
      }>
        <Fold/>
      </Show>
      <Show when={props.block.percent!==null}>
        <progress max={100} value={props.block.percent??0} aria-label="출력에 표시된 진행률"/>
      </Show>
      <Show when={props.calls}>{calls=>
        <ol class={css.calls} data-calls aria-label="이 턴에서 읽고 실행한 것">
          <For each={calls()} keyed={false}>{call=>
            <li class={css.call}>
              <span class={css.callName}>{call().name}</span>
              <pre class={css.callText}>{call().detail}</pre>
              <Show when={call().output}>{output=>
                <details><summary>결과</summary><pre class={css.callText}>{output()}</pre></details>}
              </Show>
            </li>}
          </For>
        </ol>}
      </Show>
    </Show>
  </article>;
}

const errors:Record<string,string>={
  path:"파일을 찾거나 읽을 수 없습니다. 경로와 작업 폴더를 확인하세요.",
  binary:"UTF-8 텍스트 파일만 미리 볼 수 있습니다.",
  large:"2 MiB 이하의 파일만 미리 볼 수 있습니다.",
  link:"이 링크를 열 수 없습니다. 대상 주소를 확인하세요.",
  mouse:"현재 터미널에서 이 위치로 클릭을 전달할 수 없습니다.",
  editor:"에이전트 입력칸이 준비되고 커서가 한 줄 초안 끝에 있을 때 전송할 수 있습니다.",
  sending:"보고 전송과 입력 복원이 끝날 때까지 기다려 주세요.",
  multiline:"현재 셸에서는 여러 줄을 안전하게 보낼 수 없습니다. 한 줄씩 전송하세요.",
  unsafe:"제어 문자를 제거하고 입력을 64 KiB 이내로 줄여 주세요.",
  busy:"입력 대기열이 가득 찼습니다. 잠시 후 다시 시도하세요.",
  closed:"셸이 종료되었습니다.",
  drop:"제어 문자가 있거나 UTF-8이 아닌 경로는 셸에 입력할 수 없습니다.",
  choice:"고른 모델이나 effort를 이 CLI에 쓸 수 없습니다. 선택을 확인하세요.",
  launch:"셸 프롬프트가 보일 때 새 채팅을 시작할 수 있습니다.",
  unsent:"CLI 입력칸을 찾지 못해 보낸 내용을 넣지 못했어요. 입력창에 되돌려 두었으니 다시 보내 주세요.",
  resize:"터미널 크기를 조정하지 못했습니다.",
  // An agent with no details key keeps its fold as it is; nothing to report.
  expand:"",
};

/** How often a hidden tab reads its frame while it has a reason to (launch queues and reports
 * advance on reads, and the sidebar dot follows them). Without one it rests until woken. */
const HIDDEN_READ_MS = 1000;
const terminalKeys = [
  ["↑","ArrowUp"],["↓","ArrowDown"],["←","ArrowLeft"],["→","ArrowRight"],
  ["Enter","Enter"],["Esc","Escape"],["Tab","Tab"],
  ...Array.from("1234567890",digit=>[digit,digit] as const),
] as const;

/** One sidebar tab's session. A hidden tab keeps its shell, screen and drafts; it reads its
 * frame slowly while an agent runs or its sidebar dot is lit, so a queued agent start still goes
 * out. Otherwise, once nothing waits to be read, it stops until shown or its shell prints. */
/** What the sidebar dot shows for a tab: an agent working, asking to pick, or neither. */
export type Reported="busy"|"choice"|null;
/** The dot state a frame implies; other states keep the last one. */
function reportOf(frame:Frame,last:Reported):Reported{
  const state=frame.activity.state;
  if(frame.ended||["idle","prompt","editing"].includes(state))return null;
  if(state==="choice")return "choice";
  if(state==="progress"||state==="output"&&frame.text_output)return "busy";
  return last;
}
export function Terminal(props:{tab:string; directory:string|null; active:boolean; onActivity?:(state:Reported)=>void}){
  const [showKeys,setShowKeys]=createSignal(false);
  const [chat,setChat]=createSignal(false);
  const [terminalFrame,setTerminalFrame]=createSignal<Frame>();
  const [chatFrame,setChatFrame]=createSignal<Frame>();
  const frame=()=>chat()?chatFrame():terminalFrame();
  // Rows the agent draws below its editor (model, context, hints) stay pinned above the composer,
  // as they are, whatever they say; the conversation is everything above the editor.
  const editorAt=createMemo(()=>{
    const blocks=chatFrame()?.blocks??[];
    for(let i=blocks.length-1;i>=0;i--)if(blocks[i]!.kind==="prompt")return i;
    return blocks.length;
  });
  const conversation=createMemo(()=>(chatFrame()?.blocks??[]).slice(0,editorAt()).filter(b=>b.kind!=="prompt"));
  const agentInfo=createMemo(()=>(chatFrame()?.blocks??[]).slice(editorAt()+1).filter(b=>b.kind==="status"));
  // Turns by their submission, other output by its session line: neither moves as the scrollback
  // drops old rows, so a message keeps its element while new lines arrive.
  const key=(b:Block)=>b.turn!=null?"turn "+b.turn:"line "+((chatFrame()?.first??0)+b.start);
  // Turns frozen out of the terminal, as the backend classified them; the frame holds the rest.
  const [archived,setArchived]=createSignal<Turn[]>([]);
  /** Tool calls shown under a fold or note, by the block's session line. */
  const [shownCalls,setShownCalls]=createSignal<Map<number,Call[]>>(new Map());
  let cursor:ChatCursor={epoch:0,turn:null,tail:0};
  function keep(view:ChatView){
    const history=view.history;
    const held=history.epoch===cursor.epoch?archived():[];
    const kept=held.filter(t=>t.id>=history.first);
    if(kept.length!==archived().length||history.turns.length)setArchived(()=>[...kept,...history.turns]);
    cursor={epoch:history.epoch,turn:archived().at(-1)?.id??null,tail:view.seq};
  }
  function present(next:Frame,asChat:boolean){
    if(asChat)setChatFrame(()=>next);
    else setTerminalFrame(()=>next);
  }
  const [status,setStatus]=createSignal(native?"연결 중":"데스크톱 앱에서 열어 주세요");
  const [error,setError]=createSignal("");
  const [elapsed,setElapsed]=createSignal<number|null>(null);
  const [receiving,setReceiving]=createSignal(false);
  let sentAt:number|undefined, quiet=0;
  const activity=()=>frame()?.activity;
  const reports=()=>frame()?.reports;
  async function sendReports(){
    if(composing||writing||pending||reports()?.sending)return;
    if(await write("SendReports")) focus();
  }
  const state=()=>activity()?.state??"idle";
  const activityLine=()=>{
    const index=activity()?.line;
    return index==null?"":frame()?.rows[index]?.runs.map(run=>run.text).join("").trim();
  };
  function markSubmission(){
    sentAt=Date.now();
    setElapsed(()=>0);
  }
  function interrupt(){
    void write({Key:{key:"c",ctrl:true,shift:false,alt:false}});
    focus();
  }
  const [live,setLive]=createSignal(false);
  let surface!:HTMLDivElement, feed!:HTMLDivElement, measure!:HTMLSpanElement;
  let keyboard!:HTMLTextAreaElement, composer!:HTMLTextAreaElement;
  let timer=0, disposed=false, writing=false, pending=0, composing=false;
  const [preedit,setPreedit]=createSignal("");
  let size={cols:120,rows:40};
  const viewport=()=>chat()?feed:surface;
  const focus=()=> (chat()?composer:keyboard).focus({preventScroll:true});
  // Shown again: take the keyboard (the resize observer sends the new size).
  createEffect(()=>props.active,active=>{
    if(active&&live())requestAnimationFrame(focus);
  });
  const following=[true,true];
  const folds=new Map<HTMLDetailsElement,Animation>();
  let foldRevision=0;
  function reveal(details:HTMLDetailsElement){
    animateFold(details,true);
    return ()=>{
      folds.get(details)?.cancel();
      folds.delete(details);
    };
  }
  function toggleDetails(e:MouseEvent){
    const summary=e.target instanceof Element?e.target.closest("summary"):null;
    const details=summary?.parentElement;
    // The calls' own result folds open as plain details.
    if(e.defaultPrevented||!(details instanceof HTMLDetailsElement)||details.closest("[data-calls]"))return;
    e.preventDefault();
    animateFold(details,details.dataset.closing==="true"||!details.open);
    if(!chat())return;
    // What the turn did comes from the agent's log. An agent without one is asked to show it,
    // unless the turn is frozen (no longer on the agent's screen: it opens with what was kept).
    void showCalls(details.closest("article")).then(logged=>{
      if(!logged&&!details.closest("[data-frozen]"))expandAgent(e);
    });
  }
  /** Shows or hides, under a fold or note, the tool calls its turn made as the agent logged them.
   * False when the agent keeps no log, so only its own screen can show more. */
  async function showCalls(article:Element|null){
    const line=Number((article as HTMLElement|null)?.dataset.line);
    const owner=(article as HTMLElement|null)?.dataset.owner;
    if(!article||owner===undefined||Number.isNaN(line))return false;
    if(shownCalls().has(line)){
      setShownCalls(map=>{const next=new Map(map);next.delete(line);return next});
      return true;
    }
    const calls=await readActivity(props.tab,Number(owner)).catch(()=>null);
    if(!calls)return false;
    if(calls.length)setShownCalls(map=>new Map(map).set(line,calls));
    return true;
  }
  // An agent without a log: a fold only holds what it printed, so ask it to show the details: a
  // click where it takes clicks, otherwise its own details key. The chat then shows what it draws.
  function expandAgent(e:MouseEvent){
    if(chatFrame()?.mouse_start!=null)clickChat(e,true);
    else void write("Expand");
  }
  function animateFold(details:HTMLDetailsElement,opening:boolean){
    const summary=details.querySelector("summary")!;
    const body=details.lastElementChild as HTMLElement;
    const start=details.getBoundingClientRect().height;
    folds.get(details)?.cancel();
    folds.delete(details);
    delete details.dataset.closing;
    if(!start||window.matchMedia("(prefers-reduced-motion: reduce)").matches){
      details.open=opening;
      return;
    }
    foldRevision++;
    // Keep the summary in normal flow and measure the child independently.
    details.style.height=start+"px";
    details.open=true;
    const collapsed=summary.getBoundingClientRect().height;
    const target=opening?collapsed+body.offsetHeight+parseFloat(getComputedStyle(body).marginTop):collapsed;
    if(!opening)details.dataset.closing="true";
    const animation=details.animate(
      [{height:start+"px"},{height:target+"px"}],
      {duration:220,easing:"cubic-bezier(.22,.8,.25,1)",fill:"both"},
    );
    folds.set(details,animation);
    animation.onfinish=()=>{
      if(folds.get(details)!==animation)return;
      details.open=opening;
      details.style.removeProperty("height");
      delete details.dataset.closing;
      folds.delete(details);
      animation.cancel();
    };
  }
  function switchMode(next:boolean){
    if(next===chat())return;
    const old=viewport();
    following[Number(chat())]=old.scrollHeight-old.scrollTop-old.clientHeight<32;
    const latest=frame();
    if(latest)present(latest,next);
    setChat(()=>next);
    requestAnimationFrame(()=>{
      if(following[Number(next)])viewport().scrollTop=viewport().scrollHeight;
      focus();
    });
  }
  const [source,setSource]=createSignal<SourcePreview|null>(null);
  let opening=false;
  function clickChat(e:MouseEvent,summary=false){
    const snapshot=chatFrame();
    if(snapshot?.mouse_start==null||e.shiftKey||e.button!==0||!e.detail)return;
    const span=e.target instanceof Element?e.target.closest<HTMLElement>("[data-run]"):null;
    if(!span||!!span.closest("summary")!==summary||!feed.contains(span)||span.closest("[data-frozen]"))return;
    const index=Number(span.closest<HTMLElement>("[data-source-row]")?.dataset.sourceRow);
    const row=snapshot.rows[index];
    const y=index-snapshot.mouse_start+1;
    if(!row||y<1||y>size.rows)return;

    // Locate the actual glyph, including wrapped proportional text and wide characters.
    const range=document.createRange();
    const walker=document.createTreeWalker(span,NodeFilter.SHOW_TEXT);
    let offset=row.runs.slice(0,Number(span.dataset.run)).reduce((n,r)=>n+r.text.length,0);
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      let at=0;
      for(const glyph of node.textContent??""){
        range.setStart(node,at);
        at+=glyph.length;
        range.setEnd(node,at);
        const rect=range.getBoundingClientRect();
        if(e.clientX>=rect.left&&e.clientX<rect.right&&e.clientY>=rect.top&&e.clientY<rect.bottom){
          void write({ChatClick:{y,offset,text:row.runs.map(r=>r.text).join("")}});
          return;
        }
        offset+=glyph.length;
      }
    }
  }
  async function activate(e:MouseEvent|KeyboardEvent){
    const target=e.target instanceof Element?e.target.closest<HTMLElement>("[data-link]")?.dataset.link:null;
    if(e instanceof KeyboardEvent&&e.key!=="Enter")return;
    if(e instanceof MouseEvent&&window.getSelection()?.toString())return;
    if(!target){
      if(e instanceof MouseEvent&&chat()){
        // A note is the agent's one-line summary of what it did ("Read 1 file"). It opens with the
        // calls the agent logged; an agent without a log is asked to show what it covers: by a
        // click where it takes clicks, otherwise with its details key.
        const note=e.target instanceof Element?e.target.closest("article[data-kind=note]"):null;
        if(e.target instanceof Element&&e.target.closest("[data-calls]"))return;
        if(!note||e.button!==0||e.shiftKey){clickChat(e);return}
        void showCalls(note).then(logged=>{
          if(logged||note.closest("[data-frozen]"))return;
          if(chatFrame()?.mouse_start!=null)clickChat(e);
          else void write("Expand");
        });
      }
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if(opening)return;
    opening=true;
    setError(()=>"");
    try{
      const result=await openTarget(props.tab,target);
      if(result)setSource(()=>result);
      else focus();
    }catch(reason){
      setError(()=>(errors[String(reason)]??errors.link!)+"  "+target);
    }finally{opening=false}
  }
  function clickSurface(e:MouseEvent){
    if(window.getSelection()?.toString()||!(e.target instanceof Element)||e.target.closest("[data-link]"))return;
    focus();
    const first=terminalFrame()?.mouse_start;
    if(first==null||e.shiftKey||e.button!==0)return;
    const rect=surface.getBoundingClientRect();
    const x=1+Math.floor((e.clientX-rect.left+surface.scrollLeft)/measure.getBoundingClientRect().width);
    const y=1+Math.floor((e.clientY-rect.top+surface.scrollTop)/22)-first;
    if(x>0&&x<=size.cols&&y>0&&y<=size.rows)void write({Click:{x,y}});
  }
  // A full-screen program (alternate screen) has no scrollback here; it scrolls itself.
  function wheelSurface(e:WheelEvent){
    if(chat()||!live()||surface.scrollHeight>surface.clientHeight+1||!e.deltaY)return;
    e.preventDefault();
    const rect=surface.getBoundingClientRect();
    const x=Math.min(size.cols,Math.max(1,1+Math.floor((e.clientX-rect.left+surface.scrollLeft)/measure.getBoundingClientRect().width)));
    const y=Math.min(size.rows,Math.max(1,1+Math.floor((e.clientY-rect.top+surface.scrollTop)/22)));
    const up=e.deltaY<0;
    const steps=Math.min(5,Math.max(1,Math.round(Math.abs(e.deltaY)/40)));
    // A shell that can't take wheel input refuses it; that is not an error to show.
    for(let i=0;i<steps;i++)queue=queue.then(()=>send(props.tab,{Wheel:{x,y,up}})).then(()=>{},()=>{});
  }
  function outputMenu(e:MouseEvent){
    const t=e.target;
    if(t instanceof HTMLTextAreaElement||t instanceof HTMLInputElement)return;
    const body=chat()?feed:surface, selection=window.getSelection();
    const selectedText=selection&&!selection.isCollapsed&&body.contains(selection.anchorNode)&&body.contains(selection.focusNode)
      ?selection.toString():"";
    if(openMenu(e.clientX,e.clientY,buildTerminalMenu({selectedText,body})))e.preventDefault();
  }
  let fastUntil=0, polling=false, hiddenRead=0;
  // Resting: a hidden tab with nothing to read, polling stopped until `wake`. `listening` once
  // the wake event is subscribed; `woken` catches a wake that lands before `rest` answers.
  let resting=false, listening=false, woken=false, agentRunning=false, reportsSending=false;
  function wake(now=false){
    if(now)hiddenRead=0;
    if(!resting||disposed)return;
    resting=false;
    clearTimeout(timer);
    timer=window.setTimeout(poll,0);
  }
  // Shown again: read at once.
  createEffect(()=>props.active,active=>{
    if(active)wake(true);
  });
  // Last dot state sent to the sidebar, kept outside signals (SUI 1.1).
  let reported:Reported=null;
  /** The last batch of unsent prompts handed back; the first frame only sets where to start. */
  let unsentSeq:number|undefined;
  function navigate(){
    fastUntil=performance.now()+400;
    resting=false;
    if(!polling&&!disposed){
      clearTimeout(timer);
      timer=window.setTimeout(poll,8);
    }
  }
  let queue=Promise.resolve();
  function write(input:Input){
    if(!live())return Promise.resolve(false);
    if(pending>=64){setError(()=>errors.busy!);return Promise.resolve(false)}
    pending++;
    const result=queue.then(()=>send(props.tab,input)).then(()=>{
      wake(true);
      if(chat()&&typeof input==="object"&&("Key" in input||"Submit" in input||"Launch" in input||"ChatClick" in input))navigate();
      return true;
    },e=>{
      const message=errors[String(e)]??"입력을 전달하지 못했습니다.";
      if(message)setError(()=>message);
      return false;
    }).finally(()=>pending--);
    queue=result.then(()=>{});
    return result;
  }
  /** A new chat: the agent's command goes to the shell's prompt; the role line (`role: standalone` for a standalone session) goes first in the composer. */
  async function launch(model:ChatModel,role:string){
    if(!await write({Launch:{provider:model.provider,model:model.model,effort:model.effort}}))
      return error()||"새 채팅을 시작하지 못했습니다.";
    setError(()=>"");
    if(!composer.value.startsWith(`role: ${role}\n`))composer.value=`role: ${role}\n`+composer.value;
    if(!chat())switchMode(true);
    focus();
    return null;
  }
  const newChat=()=>openNewChat({ready:()=>!!frame()?.shell_prompt,launch});
  async function submit(){
    if(writing||composing)return;
    writing=true;
    const value=composer.value;
    const answering=state()==="choice";
    if(await write({Submit:value})){
      if(composer.value===value)composer.value="";
      if(!answering)markSubmission();
      feed.scrollTop=feed.scrollHeight;
    }
    writing=false;
    focus();
  }
  function pressKey(key:string){
    void write({Key:{key,ctrl:false,alt:false,shift:false}});
    focus();
  }
  // A key that ends an IME composition (Enter, Tab, an arrow) arrives as a composing keydown,
  // often with key "Process". Some browsers send it again once the text is committed and some
  // don't, so remember it by its physical code and replay it only if no second keydown comes.
  let held:{key:string;ctrl:boolean;alt:boolean;shift:boolean}|null=null, heldTimer=0;
  const ending:Record<string,string>={Enter:"Enter",NumpadEnter:"Enter",Tab:"Tab",Escape:"Escape",
    ArrowUp:"ArrowUp",ArrowDown:"ArrowDown",ArrowLeft:"ArrowLeft",ArrowRight:"ArrowRight"};
  function hold(e:KeyboardEvent){
    const key=ending[e.code];
    held=key?{key,ctrl:e.ctrlKey,alt:e.altKey,shift:e.shiftKey}:null;
  }
  function endComposition(){
    composing=false;
    setPreedit(()=>"");
    if(!chat())type();
    clearTimeout(heldTimer);
    if(held)heldTimer=window.setTimeout(()=>{
      const key=held;
      held=null;
      if(!key||!live())return;
      if(chat()){
        if(key.key==="Enter"&&!key.shift){
          composer.value=composer.value.replace(/\r?\n$/,"");
          void submit();
        }
      }else void write({Key:key}).then(ok=>{if(ok&&key.key==="Enter")markSubmission()});
    },30);
  }
  function keydown(e:KeyboardEvent){
    e.stopPropagation();
    if(composing||e.isComposing||e.keyCode===229){hold(e);return}
    if(held&&ending[e.code]===held.key){held=null;clearTimeout(heldTimer)}
    if(chat()){
      if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();void submit()}
      // The agent's details key, as in its own terminal (the webview would open a file dialog).
      else if(e.ctrlKey&&!e.altKey&&!e.shiftKey&&e.code==="KeyO"){e.preventDefault();void write("Expand")}
      else if(!composer.value&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey&&
        (e.key.startsWith("Arrow")||e.key==="Escape")){
        e.preventDefault();
        pressKey(e.key);
      }
      return;
    }
    if(e.metaKey||e.ctrlKey&&e.code==="KeyV")return;
    if(e.ctrlKey&&e.code==="KeyC"&&window.getSelection()?.toString())return;
    if(!["Enter","Escape","Tab","Backspace","Delete","Insert","Home","End","PageDown","PageUp",
      "ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)&&
      !((e.ctrlKey||e.altKey)&&e.key.length===1))return;
    e.preventDefault();
    void write({Key:{key:e.key,ctrl:e.ctrlKey,alt:e.altKey,shift:e.shiftKey}}).then(ok=>{
      if(ok&&e.key==="Enter")markSubmission();
    });
  }
  function type(){
    if(composing||!keyboard.value)return;
    // An Enter held from the composition is replayed as a key, not as a typed newline.
    const text=held?.key==="Enter"?keyboard.value.replace(/\r?\n$/,""):keyboard.value;
    keyboard.value="";
    if(text)void write({Text:text});
  }
  /** The terminal's size: the `terminal.columns` and `terminal.rows` settings, never the window's. A window
   * resize would make an inline agent repaint its screen at the new width over its scrollback; at a fixed
   * size it never sees one, and the terminal view scrolls instead. */
  async function configuredSize(){
    const values=await loadSettings().then(view=>view.values,()=>null);
    return values?sizeOf(values):size;
  }
  const sizeOf=(values:SettingValues)=>({cols:values["terminal.columns"],rows:values["terminal.rows"]});
  function fail(){
    if(reported){reported=null;props.onActivity?.(null)}
    sentAt=undefined;
    setLive(()=>false);
    setStatus(()=>"연결 실패");
    setError(()=>"로컬 셸에 연결하지 못했습니다.");
  }
  // Prompts the agent never took go back into the composer, after anything typed since.
  function restoreUnsent(next:Frame){
    const seq=next.unsent?.seq??0;
    const first=unsentSeq===undefined;
    if(seq===unsentSeq)return;
    unsentSeq=seq;
    if(first||!next.unsent)return;
    const back=next.unsent.texts.join("\n\n");
    composer.value=composer.value?`${composer.value}\n\n${back}`:back;
    setError(()=>errors.unsent!);
  }
  async function poll(){
    if(disposed||polling)return;
    polling=true;
    try{
      const shown=!!viewport().clientHeight;
      if((shown||performance.now()-hiddenRead>=HIDDEN_READ_MS)&&!window.getSelection()?.toString()){
        if(!shown)hiddenRead=performance.now();
        let next:Frame|null;
        if(chat()){
          const view=await readChat(props.tab,cursor);
          if(disposed)return;
          if(view)keep(view);
          next=view?.tail??null;
        }else next=await readFrame(props.tab,false);
        if(disposed)return;
        if(next){
          const pane=viewport();
          const revision=foldRevision;
          const follow=(pane!==feed||!folds.size)&&pane.scrollHeight-pane.scrollTop-pane.clientHeight<32;
          if(next.ended||["idle","prompt","choice"].includes(next.activity.state)){
            sentAt=undefined;
            setElapsed(()=>null);
            clearTimeout(quiet);
            setReceiving(()=>false);
          }else if(next.text_output){
            clearTimeout(quiet);
            setReceiving(()=>true);
            quiet=window.setTimeout(()=>setReceiving(()=>false),800);
          }
          present(next,chat());
          restoreUnsent(next);
          agentRunning=!!next.agent;
          reportsSending=next.reports.sending;
          const report=reportOf(next,reported);
          if(report!==reported){reported=report;props.onActivity?.(report)}
          if(follow)requestAnimationFrame(()=>{
            if(pane.clientHeight&&(pane!==feed||revision===foldRevision&&!folds.size)){
              pane.scrollTop=pane.scrollHeight;
            }
          });
          // A terminal wider than the pane scrolls sideways to keep the cursor in view while typing.
          if(pane===surface&&next.cursor)requestAnimationFrame(()=>{
            const cell=measure.getBoundingClientRect().width, at=next.cursor![1]*cell;
            if(at<surface.scrollLeft||at+cell*2>surface.scrollLeft+surface.clientWidth){
              surface.scrollLeft=Math.max(0,at-surface.clientWidth/2);
            }
          });
          if(next.ended){setLive(()=>false);setStatus(()=>"종료됨");return}
        }
        // No agent, no lit dot: rest once the backend has nothing left to hand out.
        if(listening&&!shown&&!reported&&!agentRunning&&!reportsSending){
          woken=false;
          if(await rest(props.tab).catch(()=>false)){
            if(disposed)return;
            if(!woken&&!props.active&&!viewport().clientHeight){resting=true;return}
          }
        }
      }
      timer=window.setTimeout(poll,!viewport().clientHeight?300:performance.now()<fastUntil?16:50);
    }catch{fail()}finally{polling=false}
  }
  // Dropped files: the backend quotes the paths for the local shell, then they go where
  // typing would go — the chat composer at its caret, or the terminal as one paste.
  const [dropping,setDropping]=createSignal(false);
  let session!:HTMLElement;
  const over=(p:Point)=>{
    if(!live()||source()||!session.clientHeight)return false;
    const hit=document.elementFromPoint(p.x,p.y);
    return !!hit&&session.contains(hit);
  };
  async function dropPaths(paths:string[]){
    setError(()=>"");
    let text:string;
    try{text=await dropText(paths)}catch(e){setError(()=>errors[String(e)]??errors.drop!);return}
    if(!live())return;
    if(chat()){
      const at=composer.selectionStart, end=composer.selectionEnd, before=composer.value[at-1];
      composer.setRangeText((before&&!/\s/.test(before)?" ":"")+text,at,end,"end");
    }else void write({Paste:text});
    focus();
  }
  async function connect(){
    setError(()=>"");
    sentAt=undefined;
    setElapsed(()=>null);
    setStatus(()=>"연결 중");
    try{
      size=await configuredSize();
      cursor={epoch:0,turn:null,tail:0};
      setArchived(()=>[]);
      setShownCalls(()=>new Map());
      const loaded=await start(props.tab,size,props.directory);
      if(!loaded)setError(()=>"terminal-patterns.json을 읽거나 적용할 수 없어 기본 규칙을 사용합니다.");
      if(disposed)return;
      setLive(()=>true);
      setStatus(()=>"연결됨");
      requestAnimationFrame(focus);
      resting=false;
      void poll();
    }catch{fail()}
  }
  onSettled(()=>{
    if(!native)return;
    // Handle links before a native details/summary toggles or the terminal takes focus.
    for(const pane of [feed,surface]){
      pane.addEventListener("click",activate,true);
      pane.addEventListener("keydown",activate,true);
    }
    // Only a change to the size settings resizes the terminal, once; the window never does.
    const stopSettings=onSettingsChanged(view=>{
      const next=sizeOf(view.values);
      if(disposed||!live()||next.cols===size.cols&&next.rows===size.rows)return;
      size=next;
      void write({Resize:next});
    });
    const clock=window.setInterval(()=>{
      if(sentAt!==undefined)setElapsed(()=>Math.floor((Date.now()-sentAt!)/1000));
    },1000);
    feed.addEventListener("click",toggleDetails);
    void connect();
    const stopWake=onWake(tab=>{
      if(tab!==props.tab)return;
      woken=true;
      wake();
    });
    stopWake.then(()=>{listening=true},()=>{});
    const stopDrop=watchDropZone({
      over:p=>setDropping(()=>over(p)),
      leave:()=>setDropping(()=>false),
      drop(paths,p){
        setDropping(()=>false);
        if(paths.length&&over(p))void dropPaths(paths);
      },
    },()=>setError(()=>"파일 끌어놓기를 연결하지 못했습니다."));
    return ()=>{
      disposed=true;
      void stopWake.then(stop=>stop(),()=>{});
      stopDrop?.();
      for(const pane of [feed,surface]){
        pane.removeEventListener("click",activate,true);
        pane.removeEventListener("keydown",activate,true);
      }
      feed.removeEventListener("click",toggleDetails);
      for(const animation of folds.values())animation.cancel();
      folds.clear();
      void stopSettings.then(stop=>stop(),()=>{});
      clearTimeout(timer);
      clearTimeout(quiet);
      clearInterval(clock);
    };
  });
  return <section ref={session} class={css.session} aria-label="로컬 셸" data-dropping={dropping()?"yes":undefined}>
    <header class={css.header}>
      <strong>❯_　로컬 셸</strong>
      <span role="status" data-live={live()?"yes":"no"}>{status()}</span>
      <Show when={native&&!live()&&status()!=="연결 중"}>
        <button onClick={connect}>다시 연결</button>
      </Show>
      <div class={css.tabs}>
        <button aria-pressed={chat()?"false":"true"} onClick={()=>switchMode(false)}>터미널</button>
        <button aria-pressed={chat()?"true":"false"} onClick={()=>switchMode(true)}>채팅</button>
      </div>
    </header>
    <Show when={error()}><button role="alert" onClick={()=>setError(()=>"")}>{error()}　×</button></Show>
    <Show when={source()} keyed>{file=>
      <SourceDialog source={file} close={()=>{setSource(()=>null);requestAnimationFrame(focus)}}/>}
    </Show>
    <div class={css.output} onContextMenu={outputMenu}>
      <Show when={dropping()}>
        <div class={css.dropHint} aria-hidden="true">놓으면 경로를 {chat()?"입력칸에":"터미널에"} 넣습니다</div>
      </Show>
      <div class={css.surface} ref={surface} aria-hidden={chat()?"true":"false"}
        onClick={clickSurface} onWheel={wheelSurface}>
        <span class={css.measure} ref={measure}>M</span>
        <For each={terminalFrame()?.rows??[]} keyed={false}>{row=>
          <div class={css.row}><Line row={row()} fixed/></div>}
        </For>
        <span class={css.cursor} hidden={!terminalFrame()?.cursor}
          style={{top:(terminalFrame()?.cursor?.[0]??0)*22+"px",left:(terminalFrame()?.cursor?.[1]??0)+"ch"}}/>
        {/* The syllable being composed is drawn at the cursor; the shell only gets it on commit. */}
        <span class={css.preedit} hidden={!preedit()||!terminalFrame()?.cursor}
          style={{top:(terminalFrame()?.cursor?.[0]??0)*22+"px",left:(terminalFrame()?.cursor?.[1]??0)+"ch"}}>{preedit()}</span>
        {/* Kept at the cursor so the IME candidate window opens there. */}
        <textarea ref={keyboard} class={css.keyboard} aria-label="터미널 키 입력" spellcheck={false}
          style={{top:(terminalFrame()?.cursor?.[0]??0)*22+"px",left:(terminalFrame()?.cursor?.[1]??0)+"ch"}}
          onKeyDown={keydown} onInput={e=>{if(!e.isComposing)type()}}
          onCompositionStart={()=>{composing=true}} onCompositionUpdate={e=>setPreedit(()=>e.data)}
          onCompositionEnd={endComposition} onBlur={()=>setPreedit(()=>"")}
          onPaste={e=>{e.preventDefault();void write({Paste:e.clipboardData?.getData("text/plain")??""})}}/>
      </div>
      <div class={css.feed} ref={feed} hidden={!chat()}>
        <For each={archived()} keyed={turn=>turn.id}>{turn=>
          <For each={turn().entries} keyed={false}>{entry=>
            <div data-frozen style={{display:"contents"}}>
              <Show when={entry().line!=null} fallback={<Logged entry={entry()}/>}>
                <Message block={{start:0,end:entry().rows.length,heading_end:entry().heading,percent:null,
                  entry:entry().kind,turn:entry().turn,owner:turn().seq,kind:entry().shape as Block["kind"]}} rows={entry().rows}
                  line={entry().line!} calls={shownCalls().get(entry().line!)} reveal={reveal}/>
              </Show>
            </div>}
          </For>}
        </For>
        <For each={conversation()} keyed={key}>{block=>
          <Message block={block()} rows={chatFrame()!.rows} line={chatFrame()!.first+block().start}
            calls={shownCalls().get(chatFrame()!.first+block().start)} reveal={reveal}/>}
        </For>
        <Show when={chatFrame()?.settling}>
          <article data-kind="pending" role="status" aria-label="응답 기다리는 중">
            <span class={css.dots}><i/><i/><i/></span>
          </article>
        </Show>
      </div>
    </div>
    <footer class={css.footer}>
      <Show when={reports()?.count||reports()?.sending||reports()?.interrupted}>
        <div class={css.activity}>
          <span role="status">{reports()?.sending?"보고 전송·입력 복원 중":chat()?"워커 보고":"사용자 직접 제어 · 워커 보고"} {reports()?.count}건 대기</span>
          <button disabled={!live()||reports()?.sending||!!reports()?.backup||!reports()?.count} onClick={sendReports}>완료보고 전송</button>
        </div>
        <Show when={reports()?.interrupted}>
          <div class={css.activity}>
            <span>전송 또는 복원을 확인하지 못했습니다. 터미널을 확인하세요.</span>
            <Show when={reports()?.backup}><input aria-label="입력 백업" readonly value={reports()?.backup??""} onClick={e=>e.currentTarget.select()}/></Show>
            <button onClick={()=>void write("DismissBackup")}>확인 후 백업 닫기</button>
          </div>
        </Show>
      </Show>
      <Show when={chat()}>
        <div class={css.activity}>
          <span role="status" data-active={receiving()?"yes":"no"}>
            {live()?(receiving()&&state()==="output"?"출력 수신 중":activityLabels[state()]):status()}
            {activity()?.percent!=null&&!activityLine()?" · "+activity()!.percent+"%":""}
          </span>
          <Show when={live()&&activityLine()}>
            <span class={css.current} title={activityLine()}>{activityLine()}</span>
          </Show>
          <Show when={elapsed()!==null&&live()}>
            <span>전송 후 {Math.floor(elapsed()!/60)}분 {elapsed()!%60}초</span>
          </Show>
          <button aria-expanded={showKeys()?"true":"false"} onClick={()=>setShowKeys(v=>!v)}>터미널 키</button>
          <button disabled={!live()} title="Ctrl+C 전송" onClick={interrupt}>중단 요청</button>
        </div>
        <Show when={showKeys()}>
          <div class={css.keys} role="group" aria-label="터미널에 키 하나만 전송">
            {terminalKeys.map(([label,key])=>
              <button disabled={!live()} title={key+" 키만 전송"} onClick={()=>pressKey(key)}>{label}</button>)}
          </div>
        </Show>
      </Show>
      <div hidden={chat()}>키보드 직접 입력　·　Ctrl+C 중단　·　Ctrl+V 붙여넣기</div>
      <Show when={native&&chat()&&!frame()?.agent}>
        <div class={css.activity}>
          <button disabled={!live()||!frame()?.shell_prompt} title={frame()?.shell_prompt?"":"셸 프롬프트가 보일 때 시작할 수 있어요"}
            onClick={newChat}>＋ 새 채팅</button>
        </div>
      </Show>
      <Show when={native&&frame()?.agent}>{running=>
        <div hidden={!chat()}>
          <AgentPicker running={running()} known={frame()?.agent_known??null} wait={frame()?.agent_wait??null} disabled={!live()}
            onSwitch={next=>void write({Switch:next})}
            onError={message=>setError(()=>message)}/>
        </div>}
      </Show>
      <Show when={chat()&&agentInfo().length}>
        <div class={css.agentInfo} aria-label="에이전트 정보">
          <For each={agentInfo().flatMap(b=>chatFrame()!.rows.slice(b.start,b.end))} keyed={false}>{row=>
            <div><Line row={row()} fixed={false} trim/></div>}
          </For>
        </div>
      </Show>
      <div hidden={!chat()} class={css.compose}>
        <textarea ref={composer} rows={2} disabled={!live()} aria-label="셸에 보낼 내용"
          placeholder={state()==="choice"?"선택지 입력 또는 ↑ ↓ 이동 · Enter 확인":"셸에 보낼 내용 입력　·　Shift+Enter 줄바꿈"}
          onKeyDown={keydown} onCompositionStart={()=>{composing=true}} onCompositionEnd={endComposition}/>
        <button disabled={!live()} onClick={submit}>전송 ↑</button>
      </div>
    </footer>
  </section>;
}
