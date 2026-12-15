import { responsive } from "../../../shared/tokens/responsive";
import { animation as timing } from "../../../shared/tokens/theme.css";
import { inputQueue } from "./inputQueue";
import { followDrawerDrag, type DrawerPull } from "../interactions/drawerPull";
import { fitScale, needsGrid, proseContinuations, tableCells, terminalCell } from "./prose";
import type { JSX } from "@solidjs/web";
import { setting, shouldReduceMotion } from "../state/settings";
import { terminalDefaultBackground } from "../../../shared/tokens/theme.css";
import SquareTerminal from "@lucide/solid/icons/square-terminal";
import MessagesSquare from "@lucide/solid/icons/messages-square";
import ArrowUp from "@lucide/solid/icons/arrow-up";
import Plus from "@lucide/solid/icons/plus";
import Camera from "@lucide/solid/icons/camera";
import Images from "@lucide/solid/icons/images";
import FileText from "@lucide/solid/icons/file-text";
import X from "@lucide/solid/icons/x";
import Keyboard from "@lucide/solid/icons/keyboard";
import OctagonX from "@lucide/solid/icons/octagon-x";
import Copy from "@lucide/solid/icons/copy";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { watchDropZone, type Point } from "../../../services/external";
import { beforeReload, can, watchStatus } from "../../../services/host";
import { SourceDialog } from "./SourcePreview";
import { answered, pointAgentEntry, type Choice } from "../../../services/agents";
import { rememberEntry, agents, ensureAgents, forgetEntry, noteRecent } from "./agentCatalog";
import { plan, providerOf, waiting } from "./agentChoice";
import { ModelPicker } from "./ModelPicker";
import { StartPanel } from "./StartPanel";
import { SlideToggle } from "../../../shared/components/SlideToggle";
import { Snackbar } from "../../../shared/components/Snackbar";
import { catalogModels, chatRoles, chatSelection, familyKey, modelKey, STANDALONE } from "./newChat";
import { defaultCatalog } from "../state/models";
import { work } from "../state/workspaceStore";
import { entryKey, keep, liveEntries } from "./chatHistory";

import { attach, dropText, onWake, openTarget, type SourcePreview, readActivity, readChat, readFrame, rest, send, start, type Block, type Call, type ChatCursor, type Frame, type Turn, type Input, type Row, type Run } from "../../../services/terminal";
import * as css from "./Terminal.css";
import { loadSettings, onSettingsChanged, type SettingValues } from "../../../services/settings";
import { openMenu } from "../interactions/contextMenu";
import { buildTerminalMenu } from "../interactions/menus";

let lastRole = STANDALONE, lastModel = "";
const graphemes=new Intl.Segmenter(undefined,{granularity:"grapheme"});
// On a fixed grid every character outside ASCII gets a box of its own cells: fallback fonts draw
// Hangul, box drawing and symbols at their own widths, which would pull the grid apart. The
// backend gives wide characters runs of their own, so a run is all two-cell or all one-cell.
function gridCells(run:Run){
  if(!/[^\x20-\x7e]/.test(run.text))return null;
  const cells=Array.from(graphemes.segment(run.text),s=>s.segment);
  if(cells.length*2===run.width)return {cells,cls:css.wide};
  return cells.length===run.width?{cells,cls:css.narrow}:null;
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
  return <For each={visibleRuns()}  keyed={false}>{(run,i) =>{
    const cells=createMemo(()=>props.fixed?gridCells(run()):null);
    let runElement!: HTMLSpanElement;
    createEffect(() => [run(), props.fixed] as const, ([value, fixed]) => {
      runElement.style.setProperty("--run-fg", value.fg);
      runElement.style.setProperty("--run-bg", fixed && value.bg !== terminalDefaultBackground ? value.bg : "transparent");
      runElement.style.setProperty("--run-width", value.width + "ch");
    });
    return <span data-run={i} title={run().link ?? undefined} data-link={run().link??undefined}
      role={run().link?"link":undefined} tabindex={run().link?0:undefined} class={css.run}
      data-fixed={props.fixed ? "yes" : undefined}
      data-bold={run().style & 1 ? "yes" : undefined}
      data-italic={run().style & 2 ? "yes" : undefined}
      data-dim={run().style & 8 ? "yes" : undefined}
      data-decoration={run().link || run().style & 4 ? "underline" : run().style & 16 ? "strike" : undefined}
      ref={runElement}>{cells()
      ?<For each={cells()!.cells} keyed={false}>{cell=><span class={cells()!.cls}>{cell()}</span>}</For>
      :!props.fixed&&i===visibleRuns().length-1&&(!props.row.wrap||run().text.endsWith("  "))
        ?run().text.trimEnd():run().text}</span>;}}
  </For>;
}

/** On a touch keyboard Enter is a new line; the send button sends. */
const touchTyping = typeof matchMedia==="function" && matchMedia(responsive.touch).matches;
const activityLabels = {
  choice:"선택 대기", idle:"입력 대기", ended:"셸 종료", surface:"터미널 화면", prompt:"입력 대기",
  editing:"프롬프트", progress:"진행 표시", group:"출력", output:"출력",
};

/** The sheet stays in natural cells. Only the outer box participates in scrolling. */
function FitSheet(props:{children:JSX.Element; fit:boolean; terminal?:boolean; original?:()=>string}){
  let box!:HTMLDivElement,sheet!:HTMLDivElement,dialog!:HTMLDialogElement;
  const [small,setSmall]=createSignal(false);
  function measure(){
    if(!box.clientWidth||!sheet.offsetWidth)return;
    const scale=props.fit?fitScale(box.clientWidth,sheet.offsetWidth+1):1;
    sheet.style.transform=scale<1?`scale(${scale})`:"";
    box.style.height=scale<1?`${Math.ceil(sheet.offsetHeight*scale)}px`:"";
    setSmall(()=>scale<0.95);
  }
  onSettled(()=>{
    const observer=new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(sheet);
    return ()=>observer.disconnect();
  });
  createEffect(()=>props.fit,()=>{measure()});
  function enlarge(){
    dialog.querySelector("pre")!.textContent=props.original!();
    dialog.showModal();
  }
  return <>
    <div ref={box} class={css.fitBox} data-fit={props.fit?"yes":undefined}>
      <div ref={sheet} class={css.sheet} data-terminal={props.terminal?"yes":undefined}>{props.children}</div>
    </div>
    <Show when={props.original&&small()}>
      <button class={css.viewButton} onClick={enlarge}>크게 보기</button>
      <dialog ref={dialog} class={css.fullGrid} aria-label="원본 출력">
        <button class={css.viewButton} onClick={()=>dialog.close()}>닫기</button>
        <pre/>
      </dialog>
    </Show>
  </>;
}

/** An entry keeps its id when it moves into history. Calls belong to its submission. */
function Message(props:{block:Block; rows:Row[]; columns:number; id:string; calls?:Call[]; releaseFold:(details:HTMLDetailsElement)=>void}) {
  function Fold(){
    let details!:HTMLDetailsElement;
    onSettled(()=>()=>props.releaseFold(details));
    return <details ref={details}>
      <summary>{lines(props.block.start,props.block.heading_end,false)}</summary>
      <div class={css.children}>{lines(props.block.heading_end,props.block.end,false)}</div>
    </details>;
  }
  const kind=()=>props.block.kind;
  const continuations=createMemo(()=>kind()==="flow"
    ?proseContinuations(props.rows,props.block.start,props.block.end,props.columns):new Set<number>());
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
  // Ignore default padding when fitting a drawing to the pane.
  function trimmed(row:Row):Row{
    const runs=row.runs.slice();
    while(runs.length){
      const run=runs[runs.length-1]!;
      if(run.bg!==terminalDefaultBackground)break;
      const text=run.text.trimEnd();
      if(text){runs[runs.length-1]={...run,text,width:run.width-(run.text.length-text.length)};break;}
      runs.pop();
    }
    return {...row,runs};
  }
  function Grid(range:{start:number;end:number;raw?:boolean}){
    const rows=createMemo(()=>props.rows.slice(range.start,range.end));
    const table=createMemo(()=>range.raw?null:tableCells(rows()));
    const original=()=>rows().map(row=>row.runs.map(r=>r.text).join("").trimEnd()).join("\n");
    return <div class={css.grid}>
      <Show when={table()} fallback={
        <FitSheet fit original={original}>
          <For each={rows()} keyed={false}>{(row,i)=>gridRow(range.start+i,trimmed(row()),css.aligned)}</For>
        </FitSheet>
      }>{cells=>
        <table class={css.compactTable}><tbody>
          <For each={cells()} keyed={false}>{fields=>
            <tr><For each={fields()} keyed={false}>{field=><td>{field()}</td>}</For></tr>}
          </For>
        </tbody></table>}
      </Show>
    </div>;
  }
  // Keep a diagram together so all its rows use the same scale.
  function segments(start:number,end:number){
    const out:{start:number;end:number;grid:boolean}[]=[];
    // What the user typed is a message, not a table, even with spaces lined up in it.
    const aligned=(j:number)=>kind()!=="input"&&kind()!=="status"&&needsGrid(props.rows[j]!);
    for(let j=start;j<end;j++){
      const last=out[out.length-1], grid=aligned(j);
      if(last&&last.grid&&grid)last.end=j+1;
      else out.push({start:j,end:j+1,grid});
    }
    return out;
  }
  function lines(start:number,end:number,mono:boolean){
    if(mono)return <Grid start={start} end={end} raw/>;
    return <For each={segments(start,end)} keyed={false}>{segment=>
      <Show when={segment().grid} fallback={
        <span data-source-row={segment().start} class={props.rows[segment().start]!.aligned
          ?css.wrappedDetail:continuations().has(segment().start)?css.continuation:undefined}>
          <Line row={props.rows[segment().start]!} fixed={false} trim={kind()==="status"}/>
          <Show when={!joined(props.rows[segment().start]!)&&!continuations().has(segment().start+1)&&segment().start+1<end}><br/></Show>
        </span>}>
        <Grid start={segment().start} end={segment().end}/>
      </Show>}
    </For>;
  }
  return <article data-kind={kind()} data-entry={props.id} data-owner={props.block.owner??undefined}>
    <Show when={kind()!=="gap"}>
      <Show when={copyable()}>
        <button class={css.copy} data-tip="이 출력 복사" onClick={copyText}><Copy/> {copied()?"복사됨":"복사"}</button>
      </Show>
      <Show when={canFold()} fallback={
        <div class={css.content}>{props.block.submission??lines(props.block.start,props.block.end,fixed())}</div>
      }>
        <Fold/>
      </Show>
      <Show when={props.block.percent!==null}>
        <progress max={100} value={props.block.percent??0} aria-label="출력에 표시된 진행률"/>
      </Show>
      <Show when={kind()==="note"&&props.calls}>{calls=>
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

/** The attach menu's rows: each opens the device's own picker, set for what it shows. */
const PICKS=[
  { label:"카메라", icon:Camera, accept:"image/*", capture:true },
  { label:"사진", icon:Images, accept:"image/*", capture:false },
  { label:"파일", icon:FileText, accept:"", capture:false },
];
/** A photo larger than the agent needs is sent as a JPEG of at most 2048 px a side; anything else as is. */
async function shrink(file:File):Promise<Blob>{
  if(!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type))return file;
  let image:ImageBitmap;
  try{image=await createImageBitmap(file)}catch{return file}
  const scale=Math.min(1,2048/Math.max(image.width,image.height));
  if(scale===1&&file.size<=1.5*(1<<20)){image.close();return file}
  const canvas=new OffscreenCanvas(Math.round(image.width*scale),Math.round(image.height*scale));
  canvas.getContext("2d")!.drawImage(image,0,0,canvas.width,canvas.height);
  image.close();
  const out=await canvas.convertToBlob({type:"image/jpeg",quality:.85});
  return out.size<file.size?out:file;
}
function base64(blob:Blob):Promise<string>{
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).slice(String(reader.result).indexOf(",")+1));
    reader.onerror=()=>reject("attach");
    reader.readAsDataURL(blob);
  });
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
  held:"다른 곳(데스크톱 또는 다른 기기)에서 입력 중입니다. 잠시 후 다시 보내세요.",
  DENIED:"이 기기에는 입력 권한이 없습니다.",
  closed:"셸이 종료되었습니다.",
  drop:"제어 문자가 있거나 UTF-8이 아닌 경로는 셸에 입력할 수 없습니다.",
  SIZE:"10 MiB 이하의 파일만 첨부할 수 있습니다.",
  FOLDER:"작업 폴더가 열린 탭에서만 파일을 첨부할 수 있습니다.",
  attach:"파일을 첨부하지 못했습니다.",
  choice:"고른 모델이나 effort를 이 CLI에 쓸 수 없습니다. 선택을 확인하세요.",
  draft:"터미널에 입력 중인 명령이 있습니다. 터미널에서 먼저 확인해 주세요.",
  launch:"셸 프롬프트가 보일 때 에이전트를 시작할 수 있습니다.",
  stale_menu:"CLI 화면이 변경되었습니다. 선택지를 다시 확인하세요.",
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
  if(state==="progress"||state==="output")return "busy";
  return last;
}
export function Terminal(props:{compact:boolean; onStatus:(status:string)=>void; tab:string; directory:string|null; active:boolean; onActivity?:(state:Reported)=>void;
  /** Another project folder picked on the start screen opens as a new workspace. */
  openProject?:(path:string,name:string)=>void;
  /** A rightward drag on the chat page pulls the workspace drawer out under the finger. */
  pullDrawer?:DrawerPull}){
  const [showKeys,setShowKeys]=createSignal(false);
  const [chat,setChat]=createSignal(true);
  const [terminalFrame,setTerminalFrame]=createSignal<Frame>();
  const [chatFrame,setChatFrame]=createSignal<Frame>();
  const [contentFrame,setContentFrame]=createSignal<Frame>();
  const frame=()=>chat()?chatFrame():terminalFrame();
  const conversation=createMemo(()=>liveEntries(contentFrame()?.blocks??[]));
  // Turns frozen out of the terminal, as the backend classified them; the frame holds the rest.
  const [archived,setArchived]=createSignal<Turn[]>([]);
  const [shownCalls,setShownCalls]=createSignal<Map<string,Call[]>>(new Map());
  let cursor:ChatCursor={epoch:0,turn:null,tail:0};
  function present(next:Frame,asChat:boolean){
    if(asChat)setChatFrame(()=>next);
    else setTerminalFrame(()=>next);
  }
  const [role,setRole]=createSignal(lastRole);
  const [model,setModel]=createSignal(lastModel);
  const roles=createMemo(()=>chatRoles(work.state.project));
  const catalog=createMemo(()=>catalogModels(work.state.project.catalog ?? defaultCatalog));
  const [trial,setTrial]=createSignal<Choice>();
  const selection=createMemo(()=>chatSelection(roles(),catalog(),role(),model(),agents(),trial()));
  /** The role a started agent still waits to hear: it goes in front of the first message sent to it. */
  const [pendingRole,setPendingRole]=createSignal<string|null>(null);
  const [gitRoot,setGitRoot]=createSignal<string|null>(null);
  /** Models the running agent's CLI offers (any role's list would hide some). */
  const runningModels=createMemo(()=>chatSelection([],catalog(),"","",agents()).models);
  /** A model or effort picked for the running agent goes to it through its own commands. */
  function switchRunning(key:string){
    const running=frame()?.agent;
    if(!running)return;
    const [provider="",model="",effort=""]=key.split("\t");
    const next={provider,model,effort};
    const cli=providerOf(agents(),running.provider);
    const how=plan(running,next,cli);
    if(how!=="switch"){
      if(how==="next")setError(()=>"이 CLI는 실행 중에 바꿀 수 없어요. 새 세션에서 골라 주세요.");
      return;
    }
    // A typed-in model or effort is checked against what the agent then says it runs.
    const saved=cli?.models.find(m=>m.id===next.model);
    if(saved?.custom||saved?.custom_efforts.includes(next.effort))tryChoice(next);
    void write({Switch:next});
  }
  function tryChoice(next:Choice){
    setTrial(()=>next);
    setModel(()=>modelKey(next));
  }
  let checking=false;
  const [unsent,setUnsent]=createSignal<string[]>([]);
  let verification:{choice:Choice;prompt:string;next:number;attempts:number}|undefined;
  function watchReply(choice:Choice,prompt:string){
    const candidate=trial();
    if(!candidate||familyKey(candidate)!==familyKey(choice))return;
    verification={choice:{provider:choice.provider,model:choice.model,effort:candidate.effort===choice.effort?choice.effort:""},
      prompt,next:0,attempts:0};
  }
  async function verifyReply(){
    const task=verification;
    if(!task||checking||performance.now()<task.next||frame()?.agent_wait)return;
    if(task.attempts>=32||frame()?.ended){verification=undefined;return}
    task.attempts++;
    checking=true;
    try{
      if(!await answered(props.tab,task.choice,task.prompt)||task!==verification||disposed)return;
      verification=undefined;
      await rememberEntry(task.choice);
      if(trial()&&familyKey(trial()!)===familyKey(task.choice)){
        lastModel=modelKey(task.choice);
        setTrial(()=>undefined);
      }
    }catch{
      setError(()=>"모델 응답을 확인하거나 목록에 저장하지 못했습니다.");
    }finally{
      checking=false;
      task.next=performance.now()+Math.min(15000,task.attempts*1500);
    }
  }
  let openModels=()=>{}, openRunning=()=>{};
  const [seenPrompt,setSeenPrompt]=createSignal(false);
  const preparing=()=>!frame()?.ended&&!frame()?.agent&&(!seenPrompt()||!!frame()?.shell_prompt);
  const centered=()=>preparing()&&!unsent().length&&!archived().length&&!conversation().some(b=>b.turn!=null);
  const [starting,setStarting]=createSignal(false);
  const [status,setStatus]=createSignal("연결 중");
  const [error,setError]=createSignal("");
  const [elapsed,setElapsed]=createSignal<number|null>(null);
  let sentAt:number|undefined;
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
  let output!:HTMLDivElement, surface!:HTMLDivElement, feed!:HTMLDivElement, measure!:HTMLSpanElement;
  let keyboard!:HTMLTextAreaElement, composer!:HTMLTextAreaElement;
  let timer=0, disposed=false, writing=false, pending=0, composing=false;
  const [preedit,setPreedit]=createSignal("");
  let size={cols:setting("terminal.columns"),rows:setting("terminal.rows")};
  const viewport=()=>chat()?feed:surface;
  const focus=()=> (chat()?composer:keyboard).focus({preventScroll:true});
  const [originalSize,setOriginalSize]=createSignal(false);
  const fitTerminal=()=>props.compact&&!originalSize();
  // Shown again: take the keyboard.
  createEffect(()=>props.active,active=>{
    if(active&&live())requestAnimationFrame(focus);
  });
  const following=[true,true];
  const folds=new Map<HTMLDetailsElement,Animation>();
  let foldRevision=0;
  function releaseFold(details:HTMLDetailsElement){
    folds.get(details)?.cancel();
    folds.delete(details);
  }
  function toggleDetails(e:MouseEvent){
    const summary=e.target instanceof Element?e.target.closest("summary"):null;
    const details=summary?.parentElement;
    // The calls' own result folds open as plain details.
    if(e.defaultPrevented||!(details instanceof HTMLDetailsElement)||details.closest("[data-calls]"))return;
    e.preventDefault();
    animateFold(details,details.dataset.closing==="true"||!details.open);
  }
  /** Shows or hides, under a note, the tool calls its turn made as the agent logged them.
   * False when there are none to show. */
  async function showCalls(article:Element|null){
    const id=(article as HTMLElement|null)?.dataset.entry;
    const owner=(article as HTMLElement|null)?.dataset.owner;
    if(!article||owner===undefined||!id)return false;
    if(shownCalls().has(id)){
      setShownCalls(map=>{const next=new Map(map);next.delete(id);return next});
      return true;
    }
    const calls=await readActivity(props.tab,Number(owner)).catch(()=>null);
    if(!calls?.length)return false;
    setShownCalls(map=>new Map(map).set(id,calls));
    return true;
  }
  function animateFold(details:HTMLDetailsElement,opening:boolean){
    const summary=details.querySelector("summary")!;
    const body=details.lastElementChild as HTMLElement;
    const start=details.getBoundingClientRect().height;
    folds.get(details)?.cancel();
    folds.delete(details);
    delete details.dataset.closing;
    if(!start||shouldReduceMotion()){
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
      {...timing.expand,fill:"both"},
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
  createEffect(()=>props.active && props.compact ? status() : null, value=>{
    if(value!==null)props.onStatus(value);
  });
  const [showModes,setShowModes]=createSignal(false);
  let hideModes:number|undefined;
  let swipeOrigin:Touch|undefined;
  let drawerDrag:ReturnType<typeof followDrawerDrag>|undefined;
  onSettled(()=>()=>window.clearTimeout(hideModes));
  function beginSwipe(e:TouchEvent){
    swipeOrigin=undefined;
    drawerDrag?.end(e);
    drawerDrag=undefined;
    if(!props.compact || !chat()&&originalSize() || e.touches.length!==1 || !window.getSelection()?.isCollapsed)return;
    for(const node of e.composedPath()){
      // Fixed-width TUI rows can overflow the terminal even when it fits the screen.
      if(node===surface || node===output)break;
      if(node instanceof HTMLElement && (node.matches("input,textarea,button,[contenteditable=true]") ||
        (node.scrollWidth>node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX))))return;
    }
    swipeOrigin=e.touches[0];
    if(chat() && props.pullDrawer)drawerDrag=followDrawerDrag(e,1,props.pullDrawer);
  }
  function cancelSwipe(e:TouchEvent){
    drawerDrag?.end(e);
    swipeOrigin=undefined;
  }
  function endSwipe(e:TouchEvent){
    const origin=swipeOrigin;
    swipeOrigin=undefined;
    if(drawerDrag?.end(e))return;
    if(!origin || !props.compact || e.touches.length || !window.getSelection()?.isCollapsed)return;
    const touch=e.changedTouches[0];
    if(!touch || touch.identifier!==origin.identifier)return;
    const dx=touch.clientX-origin.clientX;
    if(Math.abs(dx)<48 || Math.abs(dx)<Math.abs(touch.clientY-origin.clientY)*1.5)return;
    setShowModes(()=>true);
    window.clearTimeout(hideModes);
    hideModes=window.setTimeout(()=>setShowModes(()=>false),1000);
    switchMode(dx>0);
  }
  function switchMode(next:boolean){
    if(next===chat())return;
    const old=viewport();
    following[Number(chat())]=old.scrollHeight-old.scrollTop-old.clientHeight<32;
    terminalRevision=0;
    if(!next&&chatFrame()?.startup_menu==null)setTerminalFrame(()=>chatFrame());
    setChat(()=>next);
    navigate();
    requestAnimationFrame(()=>{
      if(following[Number(next)])viewport().scrollTop=viewport().scrollHeight;
      focus();
    });
  }
  const [source,setSource]=createSignal<SourcePreview|null>(null);
  let opening=false;
  function clickChat(e:MouseEvent){
    const snapshot=chatFrame();
    if(snapshot?.mouse_start==null||e.shiftKey||e.button!==0||!e.detail)return;
    const span=e.target instanceof Element?e.target.closest<HTMLElement>("[data-run]"):null;
    if(!span||span.closest("summary")||!feed.contains(span)||span.closest("[data-frozen]"))return;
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
        // calls the agent logged; without a log, the agent is asked to show what it covers: by a
        // click where it takes clicks, otherwise with its details key.
        const note=e.target instanceof Element?e.target.closest("article[data-kind=note]"):null;
        if(e.target instanceof Element&&e.target.closest("[data-calls]"))return;
        if(!note||e.button!==0||e.shiftKey){clickChat(e);return}
        void showCalls(note).then(shown=>{
          if(shown||note.closest("[data-frozen]"))return;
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
    const cell=terminalCell(e.clientX,e.clientY,measure.getBoundingClientRect());
    const x=cell.x,y=cell.y-first;
    if(x>0&&x<=size.cols&&y>0&&y<=size.rows)void write({Click:{x,y}});
  }
  // A full-screen program (alternate screen) has no scrollback here; it scrolls itself.
  function wheelSurface(e:WheelEvent){
    if(chat()||!live()||surface.scrollHeight>surface.clientHeight+1||!e.deltaY)return;
    e.preventDefault();
    const cell=terminalCell(e.clientX,e.clientY,measure.getBoundingClientRect());
    const x=Math.min(size.cols,Math.max(1,cell.x));
    const y=Math.min(size.rows,Math.max(1,cell.y));
    const up=e.deltaY<0;
    const steps=Math.min(5,Math.max(1,Math.round(Math.abs(e.deltaY)/40)));
    // A shell that can't take wheel input refuses it; that is not an error to show.
    for(let i=0;i<steps&&pending<64;i++)void write({Wheel:{x,y,up}});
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
  const enqueue=inputQueue(input=>send(props.tab,input).then(()=>{
      wake(true);
      if(!chat()||typeof input==="object"&&("Key" in input||"StartupKey" in input||"Submit" in input||"Launch" in input||"ChatClick" in input))navigate();
      return true;
    },e=>{
      if(typeof input==="object"&&"Wheel" in input)return false;
      const message=errors[String(e)]??"입력을 전달하지 못했습니다.";
      if(message)setError(()=>message);
      return false;
    }));
  function write(input:Input){
    if(!live())return Promise.resolve(false);
    if(pending>=64){setError(()=>errors.busy!);return Promise.resolve(false)}
    pending++;
    return enqueue(input).finally(()=>pending--);
  }
  /** Takes the role the started agent still waits for, as the head of its first message. */
  function takeRole(){
    const as=pendingRole();
    if(!as||!frame()?.agent||state()==="choice"||frame()?.startup_menu!=null)return "";
    setPendingRole(()=>null);
    return `role: ${as}\n\n`;
  }
  /** Starts the picked agent at the shell's prompt, its worktree's CLAUDE.md and AGENTS.md first
   * pointed at the installed entry. */
  async function launch(){
    const {picked,role:as}=selection();
    if(writing||!live()||!picked||!frame()?.shell_prompt)return;
    writing=true;
    setStarting(()=>true);
    try{
      const folder=props.directory??gitRoot();
      if(folder){
        try{await pointAgentEntry(folder)}
        catch{setError(()=>"CLAUDE.md · AGENTS.md에 엔트리 경로를 쓰지 못했습니다.");return}
      }
      if(await write({Launch:{provider:picked.provider,model:picked.model,effort:picked.effort}})){
        lastRole=as;
        setPendingRole(()=>as===STANDALONE?null:as);
        void noteRecent(picked).catch(()=>{});
        if(!trial()||familyKey(trial()!)!==familyKey(picked))lastModel=modelKey(picked);
        setError(()=>"");
      }
    }finally{
      writing=false;
      setStarting(()=>false);
      if(props.active)focus();
    }
  }
  async function submit(retry?:string){
    if(writing||composing||!live()||preparing())return;
    const value=retry??composer.value;
    const answering=state()==="choice";
    if(retry!==undefined&&(answering||!frame()?.agent))return;
    writing=true;
    try {
      const as=pendingRole();
      const head=answering||value.startsWith("role: ")?"":takeRole();
      if(await write({Submit:head+value})){
        if(!answering&&frame()?.agent)watchReply(frame()!.agent!,head+value);
        if(retry!==undefined)setUnsent(items=>items.slice(1));
        else if(composer.value===value){composer.value="";pruneAttached()}
        if(!answering)markSubmission();
        feed.scrollTop=feed.scrollHeight;
      }else if(head)setPendingRole(()=>as);
    } finally {
      writing=false;
      if(props.active)focus();
    }
  }
  /** In chat, while the composer doesn't have focus, arrows, Enter and Esc go to the agent; other
   * fields, dialogs and menus keep theirs, and Enter still presses a focused button or link. */
  function agentKey(e:KeyboardEvent){
    if(!props.active||!chat()||preparing()||e.defaultPrevented||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||!/^(Arrow|Enter$|Escape$)/.test(e.key))return;
    if(composer.closest("[inert]"))return;
    const at=document.activeElement;
    if(at===composer||at instanceof HTMLElement&&(at.isContentEditable||at.closest("input,textarea,select,dialog,[role=dialog],[role=menu]")||
      e.key==="Enter"&&at.closest("button,a,summary,[data-link]")))return;
    e.preventDefault();void write({Key:{key:e.key,ctrl:false,alt:false,shift:false}});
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
        if(key.key==="Enter"&&!key.shift&&!touchTyping){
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
      if(e.key==="Enter"&&!e.shiftKey&&!touchTyping){e.preventDefault();void submit()}
      // The agent's details key, as in its own terminal (the webview would open a file dialog).
      else if(e.ctrlKey&&!e.altKey&&!e.shiftKey&&e.code==="KeyO"){e.preventDefault();void write("Expand")}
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
    if(!text)return;
    const head=takeRole();
    if(head)void write({Paste:head});
    void write({Text:text});
  }
  /** The terminal's size: the `terminal.columns` and `terminal.rows` settings, never the window's. A window
   * resize would make an inline agent repaint its screen at the new width over its scrollback; at a fixed
   * size it never sees one, and the terminal view scrolls instead. */
  async function configuredSize(){
    const values=await loadSettings().then(view=>view.values,()=>null);
    return values?sizeOf(values):size;
  }
  /** The terminal view draws at terminal.fontSize px on lines of terminal.lineHeight % of it, apart from the app's text size. */
  const fontSize=()=>setting("terminal.fontSize");
  const lineRatio=()=>setting("terminal.lineHeight")/100;
  const lineHeight=()=>Math.round(fontSize()*lineRatio());
  createEffect(() => [fontSize(), lineHeight(), lineRatio()] as const, ([font, line, ratio]) => {
    output.style.setProperty(css.terminalFontVar, font + "px");
    output.style.setProperty(css.terminalLineVar, line + "px");
    output.style.setProperty(css.terminalRatioVar, String(ratio));
  });
  const sizeOf=(values:SettingValues)=>({cols:values["terminal.columns"],rows:values["terminal.rows"]});
  function fail(){
    if(reported){reported=null;props.onActivity?.(null)}
    sentAt=undefined;
    setLive(()=>false);
    setStatus(()=>"연결 실패");
    setError(()=>"로컬 셸에 연결하지 못했습니다.");
  }
  const question=()=>chat()&&props.active&&frame()?.startup_menu!=null?frame()?.blocks.find(b=>b.kind==="choice"):undefined;
  const menuRows=createMemo(()=>{
    const block=question();
    return block?frame()!.rows.slice(block.start,block.end):[];
  });
  let menu!:HTMLDialogElement;
  let confirmChoice!:HTMLButtonElement;
  function menuKey(key:string){
    const revision=frame()?.startup_menu;
    if(revision!=null&&live()&&can("manage"))void write({StartupKey:{revision,key}});
  }
  createEffect(()=>!!question(),open=>{
    if(!open)return;
    menu.showModal();
    return ()=>menu.close();
  });
  function restoreUnsent(next:Frame){
    const seq=next.unsent?.seq??0;
    const first=unsentSeq===undefined;
    if(seq===unsentSeq)return;
    unsentSeq=seq;
    if(first||!next.unsent)return;
    verification=undefined;
    setUnsent(items=>[...items,...next.unsent!.texts]);
  }
  let terminalRevision=0;
  async function poll(){
    if(disposed||polling)return;
    polling=true;
    try{
      const shown=!!session.clientHeight;
      const selected=window.getSelection();
      const selecting=selected&&!selected.isCollapsed&&viewport().contains(selected.anchorNode)
        &&!keyboard.contains(selected.anchorNode)&&!composer.contains(selected.anchorNode);
      if((shown||performance.now()-hiddenRead>=HIDDEN_READ_MS)&&(!selecting||!chat()&&!terminalRevision)){
        if(!shown)hiddenRead=performance.now();
        let next:Frame|null;
        const readingChat=chat();
        if(readingChat){
          const view=await readChat(props.tab,cursor);
          if(disposed)return;
          if(view){
            if(view.tail||cursor.epoch!==view.history.epoch)setContentFrame(()=>view.tail??undefined);
            cursor=keep(archived,setArchived,cursor,view);
          }
          next=view?.interaction??view?.tail??null;
        }else {
          const base=terminalFrame();
          const revision=terminalRevision;
          const update=await readFrame(props.tab,revision);
          next=null;
          if(update&&!chat()&&revision===terminalRevision){
            next=update.frame;
            if(update.prefix){
              next.rows=base!.rows.slice(0,update.prefix).concat(next.rows);
            }
            terminalRevision=update.revision;
          }
        }
        if(disposed)return;
        if(next){
          const pane=readingChat?feed:surface;
          const revision=foldRevision;
          const follow=(pane!==feed||!folds.size)&&pane.scrollHeight-pane.scrollTop-pane.clientHeight<32;
          if(next.ended||["idle","prompt","choice"].includes(next.activity.state)){
            sentAt=undefined;
            setElapsed(()=>null);
          }
          if(next.shell_prompt||next.agent)setSeenPrompt(()=>true);
          // A started agent takes the composer.
          const ready=!frame()?.agent&&!!next.agent&&!next.ended;
          present(next,readingChat);
          if(ready&&props.active&&chat()&&document.activeElement===document.body)requestAnimationFrame(focus);
          restoreUnsent(next);
          // The agent left before it heard its role: the next start picks one again.
          if(agentRunning&&!next.agent)setPendingRole(()=>null);
          agentRunning=!!next.agent;
          reportsSending=next.reports.sending;
          const report=reportOf(next,reported);
          if(report!==reported){reported=report;props.onActivity?.(report)}
          if(follow&&readingChat===chat())requestAnimationFrame(()=>{
            if(pane.clientHeight&&(pane!==feed||revision===foldRevision&&!folds.size)){
              pane.scrollTop=pane.scrollHeight;
            }
          });
          // A terminal wider than the pane scrolls sideways to keep the cursor in view while typing.
          if(pane===surface&&next.cursor&&!fitTerminal())requestAnimationFrame(()=>{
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
            if(!woken&&!props.active&&!session.clientHeight){resting=true;return}
          }
        }
      }
      timer=window.setTimeout(poll,!session.clientHeight?300:performance.now()<fastUntil?16:50);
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
    place(text);
  }
  // Picked files (a phone has no paths to drop): the host saves each into the project and
  // answers with its path, which then goes where a dropped path would.
  let picker!:HTMLInputElement, attachMenu!:HTMLDivElement;
  /** Opens the attach menu just above the + button (a popover: not clipped by the footer). */
  function placeMenu(button:HTMLElement){
    const rect=button.getBoundingClientRect();
    attachMenu.style.left=rect.left+"px";
    attachMenu.style.bottom=innerHeight-rect.top+8+"px";
  }
  function pick(accept:string, capture:boolean){
    attachMenu.hidePopover();
    picker.accept=accept;
    if(capture)picker.setAttribute("capture","environment");
    else picker.removeAttribute("capture");
    picker.click();
  }
  async function attachFiles(files:File[]){
    setError(()=>"");
    for(const file of files){
      if(!props.directory){setError(()=>errors.FOLDER!);return}
      try{
        const sent=await shrink(file);
        if(sent.size>10<<20)throw "SIZE";
        const text=await attach(props.directory,sent===file?file.name:file.name.replace(/\.[^.]*$/,"")+".jpg",await base64(sent));
        if(!place(text))continue;
        // The preview is the device's own copy of what it sent; the host's path is never read back.
        setAttached(list=>[...list,{text:text.trim(),name:file.name,url:sent.type.startsWith("image/")?URL.createObjectURL(sent):null}]);
      }catch(e){setError(()=>errors[String(e)]??errors.attach!);return}
    }
  }
  /** Attachments whose path is still in the composer, shown small above it. */
  const [attached,setAttached]=createSignal<{text:string;name:string;url:string|null}[]>([]);
  /** Drops the previews whose path left the composer (sent, deleted or edited away). */
  function pruneAttached(){
    setAttached(list=>list.filter(item=>{
      const kept=composer.value.includes(item.text);
      if(!kept&&item.url)URL.revokeObjectURL(item.url);
      return kept;
    }));
  }
  function unattach(text:string){
    composer.value=composer.value.replace(text+" ","").replace(text,"");
    pruneAttached();
    composer.focus();
  }
  /** Puts text where typing would go; true when that is the chat composer. */
  function place(text:string){
    if(!live())return false;
    const inComposer=chat();
    if(inComposer){
      const at=composer.selectionStart, end=composer.selectionEnd, before=composer.value[at-1];
      composer.setRangeText((before&&!/\s/.test(before)?" ":"")+text,at,end,"end");
    }else void write({Paste:text});
    focus();
    return inComposer;
  }
  async function connect(){
    setError(()=>"");
    sentAt=undefined;
    setElapsed(()=>null);
    setStatus(()=>"연결 중");
    try{
      size=await configuredSize();
      output.style.setProperty("--terminal-width",size.cols+"ch");
      cursor={epoch:0,turn:null,tail:0};
      terminalRevision=0;
      setSeenPrompt(()=>false);
      setArchived(()=>[]);
      setShownCalls(()=>new Map());
      // A view-only device reads the running session; starting one is input.
      const loaded=can("manage")?await start(props.tab,size,props.directory):true;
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
    void ensureAgents().catch(()=>setError(()=>"사용자 모델 목록을 읽지 못했습니다."));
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
      output.style.setProperty("--terminal-width",size.cols+"ch");
      void write({Resize:next});
    });
    const clock=window.setInterval(()=>{
      void verifyReply();
      if(sentAt!==undefined)setElapsed(()=>Math.floor((Date.now()-sentAt!)/1000));
    },1000);
    feed.addEventListener("click",toggleDetails);
    document.addEventListener("keydown",agentKey);
    // A pane showing its last line keeps showing it when it gets shorter: a phone's keyboard
    // opening under the composer would otherwise hide the end until scrolled to.
    const atEnd=(pane:HTMLElement)=>pane.scrollHeight-pane.scrollTop-pane.clientHeight<32;
    const pinned=new Map<HTMLElement,boolean>();
    const noteEnd=(e:Event)=>{const pane=e.currentTarget as HTMLElement;pinned.set(pane,atEnd(pane))};
    const heights=new Map<HTMLElement,number>();
    const shrink=new ResizeObserver(entries=>{
      for(const {target} of entries){
        const pane=target as HTMLElement, was=heights.get(pane)??0;
        heights.set(pane,pane.clientHeight);
        if(pane.clientHeight<was&&pinned.get(pane))pane.scrollTop=pane.scrollHeight;
      }
    });
    for(const pane of [feed,surface]){
      pinned.set(pane,true);
      pane.addEventListener("scroll",noteEnd,{passive:true});
      shrink.observe(pane);
    }
    // What is being typed survives a reload for a new host version.
    const draftKey=`loom.draft.${props.tab}`;
    const kept=sessionStorage.getItem(draftKey);
    if(kept!==null){ composer.value=kept; sessionStorage.removeItem(draftKey); }
    const stopKeep=beforeReload(()=>{ if(composer.value)sessionStorage.setItem(draftKey,composer.value); });
    // Back online (a phone returning to the front): read the session again. Reading never
    // replays anything typed while away.
    let link="";
    const stopLink=watchStatus(next=>{
      const was=link;
      link=next.link;
      if(next.link==="open"&&was&&was!=="open"&&!disposed&&!live()&&!polling)void connect();
    });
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
      stopKeep();
      stopLink();
      void stopWake.then(stop=>stop(),()=>{});
      stopDrop?.();
      for(const pane of [feed,surface]){
        pane.removeEventListener("click",activate,true);
        pane.removeEventListener("keydown",activate,true);
      }
      feed.removeEventListener("click",toggleDetails);
      document.removeEventListener("keydown",agentKey);
      shrink.disconnect();
      for(const pane of [feed,surface])pane.removeEventListener("scroll",noteEnd);
      for(const animation of folds.values())animation.cancel();
      folds.clear();
      void stopSettings.then(stop=>stop(),()=>{});
      clearTimeout(timer);
      clearInterval(clock);
    };
  });
  createEffect(() => terminalFrame()?.cursor, cursor => {
    surface.style.setProperty("--cursor-row", String(cursor?.[0] ?? 0));
    surface.style.setProperty("--cursor-column", String(cursor?.[1] ?? 0));
  });
  return <section ref={session} class={css.session} aria-label="로컬 셸" data-dropping={dropping()?"yes":undefined}>
    <dialog ref={menu} class={css.startupDialog} aria-label="터미널 선택 요청"
      onCancel={e=>{e.preventDefault();switchMode(false)}}
      onKeyDown={e=>{
        if((["ArrowUp","ArrowDown"].includes(e.key)||frame()?.binary_choice&&["y","n"].includes(e.key))&&!e.altKey&&!e.metaKey&&!e.ctrlKey&&!e.isComposing){
          e.preventDefault();menuKey(e.key);
          if(live()&&can("manage")&&e.key.startsWith("Arrow"))confirmChoice?.focus();
        }
      }}>
      <strong>터미널 선택 요청</strong>
      <div class={css.menuText} aria-live="polite">
        <For each={menuRows()} keyed={false}>{row=>
          <div><Line row={row()} fixed={false}/></div>}
        </For>
      </div>
      <div class={css.choices}>
        <button onClick={()=>switchMode(false)}>터미널에서 보기</button>
        <Show when={live()&&can("manage")}>
          <Show when={frame()?.binary_choice}>
            <button onClick={()=>menuKey("n")}>N</button>
            <button onClick={()=>menuKey("y")}>Y</button>
          </Show>
          <button onClick={()=>menuKey("Escape")}>Esc</button>
          <button aria-label="이전 선택지" onClick={()=>menuKey("ArrowUp")}>↑</button>
          <button aria-label="다음 선택지" onClick={()=>menuKey("ArrowDown")}>↓</button>
          <button ref={confirmChoice} onClick={()=>menuKey("Enter")}>선택 확정 (Enter)</button>
        </Show>
      </div>
    </dialog>
    <ModelPicker models={selection().models} picked={selection().picked} disabled={starting()}
      anchor={()=>session} bind={open=>{openModels=open}} pick={key=>setModel(()=>key)}
      remove={(choice,part)=>void forgetEntry(choice,part).catch(()=>setError(()=>"목록에서 빼지 못했습니다."))}/>
    <ModelPicker models={runningModels()} picked={frame()?.agent??undefined} provider={frame()?.agent?.provider} disabled={!live()}
      anchor={()=>session} bind={open=>{openRunning=open}} pick={switchRunning}
      remove={(choice,part)=>void forgetEntry(choice,part).catch(()=>setError(()=>"목록에서 빼지 못했습니다."))}/>
    <header class={css.header}>
      <Show when={!props.compact}>
        <strong>❯_　로컬 셸</strong>
        <span role="status" data-live={live()?"yes":"no"}>{status()}</span>
      </Show>
      <Show when={!live()&&status()!=="연결 중"}>
        <button onClick={connect}>다시 연결</button>
      </Show>
      <div class={css.tabs} data-visible={showModes()?"yes":"no"}>
        <SlideToggle label="보기 방식" value={chat()?"chat":"terminal"}
          options={[{value:"chat",label:"채팅",icon:<MessagesSquare/>},{value:"terminal",label:"터미널",icon:<SquareTerminal/>}]}
          pick={value=>switchMode(value==="chat")}/>
      </div>
    </header>
    <Snackbar message={error()} urgent dismiss={()=>setError(()=>"")}/>
    <Show when={source()} keyed>{file=>
      <SourceDialog source={file} close={()=>{setSource(()=>null);requestAnimationFrame(focus)}}/>}
    </Show>
    <div class={css.output} ref={output} data-mode={chat()?"chat":"terminal"}
      onTouchStart={beginSwipe} onTouchMove={e=>drawerDrag?.move(e)} onTouchEnd={endSwipe} onTouchCancel={cancelSwipe}>
      <Show when={dropping()}>
        <div class={css.dropHint} aria-hidden="true">놓으면 경로를 {chat()?"입력칸에":"터미널에"} 넣습니다</div>
      </Show>
      <div class={css.surface} ref={surface} inert={chat()} onContextMenu={outputMenu} aria-hidden={chat()?"true":"false"}
        data-original={originalSize()?"yes":undefined}
        onClick={clickSurface} onWheel={wheelSurface}>
        <FitSheet fit={fitTerminal()} terminal>
          <span class={css.measure} ref={measure}>M</span>
          <For each={terminalFrame()?.rows??[]} keyed={false}>{row=>
            <div class={css.row}><Line row={row()} fixed/></div>}
          </For>
          <span class={css.cursor} hidden={!terminalFrame()?.cursor}/>
          {/* The syllable being composed is drawn at the cursor; the shell only gets it on commit. */}
          <span class={css.preedit} hidden={!preedit()||!terminalFrame()?.cursor}>{preedit()}</span>
          {/* Kept at the cursor so the IME candidate window opens there. */}
          <textarea ref={keyboard} class={css.keyboard} aria-label="터미널 키 입력" spellcheck={false}
            onKeyDown={keydown} onInput={e=>{if(!e.isComposing)type()}}
            onCompositionStart={()=>{composing=true}} onCompositionUpdate={e=>setPreedit(()=>e.data)}
            onCompositionEnd={endComposition} onBlur={()=>setPreedit(()=>"")}
            onPaste={e=>{e.preventDefault();void write({Paste:takeRole()+(e.clipboardData?.getData("text/plain")??"")})}}/>
        </FitSheet>
      </div>
      <div class={css.chatPage} inert={!chat()} aria-hidden={chat()?"false":"true"} data-preparing={preparing()?"yes":undefined} data-centered={centered()?"yes":undefined}>
      <div class={css.feed} ref={feed} hidden={centered()} onContextMenu={outputMenu}>
        <For each={archived()} keyed={turn=>turn.id}>{turn=>
          <For each={turn().entries} keyed={false}>{(entry,i)=>
            <div data-frozen class={css.frozen}>
              <Message columns={size.cols} block={{start:0,end:entry().rows.length,heading_end:entry().heading,percent:null,
                entry:entry().kind,submission:entry().input?.text??null,turn:entry().turn,owner:turn().seq,kind:entry().shape}} rows={entry().rows}
                id={entryKey(turn().seq,i)} calls={shownCalls().get(entryKey(turn().seq,i))} releaseFold={releaseFold}/>
            </div>}
          </For>}
        </For>
        <For each={conversation()} keyed={b=>b.id}>{block=>
          <Message columns={size.cols} block={block()} rows={contentFrame()!.rows} id={block().id}
            calls={shownCalls().get(block().id)} releaseFold={releaseFold}/>}
        </For>
        <Show when={unsent()[0]}>{text=>
          <div>
            <article data-kind="input" class={css.outgoing}>{text()}</article>
            <div class={css.delivery}>
              <button disabled={!live()||starting()||state()==="choice"}
                onClick={()=>void submit(text())}>다시 보내기</button>
              <button onClick={()=>{
                composer.value+=(composer.value?"\n\n":"")+text();
                setUnsent(items=>items.slice(1));
                composer.focus();
              }}>수정</button>
              <button onClick={()=>setUnsent(items=>items.slice(1))}>닫기</button>
            </div>
          </div>}
        </Show>
      </div>
      {/* The session's state floats over the feed's bottom-right corner instead of taking a row. */}
      <Show when={!preparing()}>
        <div class={css.statusDock}>
          <div class={css.status}>
            <span role="status" data-active={state()==="progress"?"yes":"no"}>
              {live()?activityLabels[state()]:status()}
              {activity()?.percent!=null&&!activityLine()?" · "+activity()!.percent+"%":""}
            </span>
            <Show when={live()&&activityLine()}>
              <span class={css.current} data-tip={activityLine()}>{activityLine()}</span>
            </Show>
            <Show when={elapsed()!==null&&live()}>
              <span>전송 후 {Math.floor(elapsed()!/60)}분 {elapsed()!%60}초</span>
            </Show>
          </div>
        </div>
      </Show>
      <footer class={css.footer}>
      <Show when={!preparing()}>
        <Show when={showKeys()}>
          <div class={css.keys} role="group" aria-label="터미널에 키 하나만 전송">
            {terminalKeys.map(([label,key])=>
              <button disabled={!live()} data-tip={key+" 키만 전송"} onClick={()=>pressKey(key)}>{label}</button>)}
          </div>
        </Show>
      </Show>
      <Show when={centered()}>
        <h2 class={css.question}>무엇을 함께 해볼까요?</h2>
      </Show>
      <Show when={preparing()}>
        <StartPanel folder={props.directory} active={props.active&&chat()} ready={live()&&can("manage")&&!!frame()?.shell_prompt&&!!selection().picked}
          disabled={starting()} roles={roles()} role={selection().role}
          pickRole={key=>{setRole(()=>key);setModel(()=>"")}}
          model={selection().picked?[selection().picked!.provider,selection().picked!.model,selection().picked!.effort].filter(Boolean).join(" · "):""}
          openModels={()=>openModels()} start={()=>void launch()}
          onRoot={root=>setGitRoot(()=>root)} onError={message=>setError(()=>message)} openProject={props.openProject}/>
      </Show>
      <div class={css.compose} hidden={preparing()}>
        <Show when={attached().length}>
          <ul class={css.previews} aria-label="첨부한 파일">
            <For each={attached()}>{item=>(
              <li title={item.name}>
                <Show when={item.url} fallback={<span class={css.previewFile}><FileText aria-hidden="true"/></span>}>
                  {url=><img src={url()} alt={item.name}/>}
                </Show>
                <button aria-label={`${item.name} 첨부 빼기`} onClick={()=>unattach(item.text)}><X/></button>
              </li>
            )}</For>
          </ul>
        </Show>
        <textarea ref={composer} rows={1} onInput={pruneAttached} disabled={!live()||!can("manage")} aria-label="셸에 보낼 내용"
          placeholder={state()==="choice"?"선택지 입력 · 입력창 밖을 누르면 ↑ ↓ Enter가 메뉴로":
            pendingRole()?`첫 메시지 앞에 role: ${pendingRole()} 이(가) 붙습니다${touchTyping?"":"　·　Shift+Enter 줄바꿈"}`:touchTyping?"셸에 보낼 내용 입력":"셸에 보낼 내용 입력　·　Shift+Enter 줄바꿈"}
          onKeyDown={keydown} onCompositionStart={()=>{composing=true}} onCompositionEnd={endComposition}
          onPaste={e=>{
            // A pasted picture (a screenshot, a copied image) is attached like a picked one; text pastes as text.
            const data=e.clipboardData;
            const files=[...data?.files??[]];
            if(!files.length||data!.getData("text/plain")||!props.directory)return;
            e.preventDefault();
            void attachFiles(files);
          }}/>
        <button class={css.attach} aria-label="파일 첨부" disabled={!live()||!can("manage")||!props.directory}
          popovertarget={`attach-${props.tab}`} onClick={e=>placeMenu(e.currentTarget)}><Plus/></button>
        <div class={css.tools}>
          <Show when={frame()?.agent}>{agent=>
            <button aria-haspopup="dialog" aria-label="모델 설정" disabled={!live()} onClick={()=>openRunning()}>
              <strong>{agent().model||(frame()?.agent_known?.model===false?"모델 알 수 없음":"기본 모델")}</strong>{agent().effort?" "+agent().effort:""}
              {frame()?.agent_wait?" · "+waiting(frame()!.agent_wait):""}
            </button>}
          </Show>
          <button disabled={!live()} aria-label="중단 요청" data-tip="Ctrl+C 전송" onClick={interrupt}><OctagonX/></button>
          <button aria-expanded={showKeys()?"true":"false"} aria-label="터미널 키" data-tip="터미널 키" onClick={()=>setShowKeys(v=>!v)}><Keyboard/></button>
        </div>
        <button aria-label="전송" disabled={!live()||starting()}
          onClick={()=>void submit()}><ArrowUp/></button>
        <div ref={attachMenu} id={`attach-${props.tab}`} class={css.attachMenu} popover="auto" role="menu" aria-label="첨부">
          <For each={PICKS}>{item=>{ const Icon=item.icon; return (
            <button role="menuitem" onClick={()=>pick(item.accept,item.capture)}>
              <span class={css.attachIcon}><Icon aria-hidden="true"/></span>{item.label}
            </button>
          ); }}</For>
        </div>
        <input ref={picker} type="file" multiple hidden onChange={e=>{
          const files=[...e.currentTarget.files??[]];
          e.currentTarget.value="";
          void attachFiles(files);
        }}/>
      </div>
      </footer>
      </div>
    </div>
    <Show when={props.compact&&!chat()}>
      <div class={css.viewTools}>
        <button class={css.viewButton} onClick={()=>switchMode(true)}>채팅</button>
        <button class={css.viewButton} onClick={()=>{
          const follow=surface.scrollHeight-surface.clientHeight-surface.scrollTop<32;
          setOriginalSize(v=>!v);
          requestAnimationFrame(()=>{
            if(fitTerminal())surface.scrollLeft=0;
            if(follow)surface.scrollTop=surface.scrollHeight;
          });
        }}>{originalSize()?"폭 맞춤":"원본 크기"}</button>
      </div>
    </Show>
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
  </section>;
}
