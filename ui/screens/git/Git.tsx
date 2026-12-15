import { Dropdown } from "../../shared/components/Dropdown";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { pickWorkspaceFolder } from "../../shared/components/FolderPicker";
import { can } from "../../services/host";
import {
  createBranch, gitOverview, openGitFolder, setGitBase, switchBranch,
  type GitOverview, type GitProblem,
} from "../../services/git";
import { asProblem, problemText } from "../../shared/gitFormat";
import { Stack } from "./Stack";
import * as css from "./Git.css";

/** Refresh while the screen is shown, so agents' commits and edits appear as floors. */
const POLL_MS = 5_000;
const EMPTY:GitOverview = {
  root:"", head:{branch:null,oid:null,upstream:null,ahead:0,behind:0}, branches:[],
  base:null, base_chosen:false, base_problem:null, layers:[], more_commits:false,
};

/** Local git of the shown workspace's folder (or the saved working folder when the workspace has
 * none): the user picks the folder, the working branch and the base. */
export function Git(props:{active:boolean; folder:string|null; workspace:string; chooseFolder:(folder:string)=>void}) {
  const [overview,setOverview] = createSignal<GitOverview|null>(null);
  const [revision,setRevision] = createSignal(0);
  const [problem,setProblem] = createSignal<GitProblem|null>(null);
  const [busy,setBusy] = createSignal(false);
  const [target,setTarget] = createSignal("");
  const [name,setName] = createSignal("");
  const [start,setStart] = createSignal("");
  // A latch read in the same tick as it is set, so it lives outside signals (SUI 1.1).
  let working = false;
  // A refresh asked for while another request runs (say, the workspace changed): run it after.
  let again = false;

  const locals = createMemo(()=>overview()?.branches.filter(b=>!b.remote) ?? [],{name:"Git.locals"});
  const remotes = createMemo(()=>overview()?.branches.filter(b=>b.remote) ?? [],{name:"Git.remotes"});

  function show(next:GitOverview|null) {
    setOverview(()=>next);
    setRevision(n=>n+1);
  }
  /** Runs one git request at a time; a refusal shows git's message and keeps the last stack. */
  async function act(request:()=>Promise<GitOverview|null>, quiet=false) {
    if(working)return false;
    working = true;
    if(!quiet)setBusy(()=>true);
    try {
      show(await request());
      setProblem(()=>null);
    } catch(error) {
      setProblem(()=>asProblem(error));
    }
    working = false;
    setBusy(()=>false);
    if(again){ again = false; void refresh(true); }
    return true;
  }
  async function refresh(quiet=false) {
    if(!await act(()=>gitOverview(props.folder),quiet))again = true;
  }

  onSettled(()=>{
    const clock = window.setInterval(()=>{
      if(props.active && document.visibilityState==="visible")void refresh(true);
    },POLL_MS);
    return ()=>clearInterval(clock);
  });
  // Switching workspaces (or their folder) shows that folder's repository.
  createEffect(()=>[props.active, props.folder] as const, ([active])=>{
    if(active)void refresh();
  });

  /** The picked folder becomes the workspace's folder; without one it is the saved working folder. */
  async function pick() {
    const folder = (await pickWorkspaceFolder().catch(()=>null))?.[0];
    if(!folder)return;
    if(props.workspace)props.chooseFolder(folder);
    else void act(()=>openGitFolder(folder));
  }
  function root() { return overview()?.root ?? ""; }
  function chooseBase(value:string) {
    const r = root();
    if(r && can("manage"))void act(()=>setGitBase(r,value||null));
  }
  function switchTo() {
    const r = root(), branch = target();
    if(r && branch)void act(()=>switchBranch(r,branch)).then(()=>setTarget(()=>""));
  }
  function create() {
    const r = root(), branch = name().trim(), from = start() || overview()?.head.branch || overview()?.head.oid || "";
    if(r && branch && from)void act(()=>createBranch(r,branch,from)).then(()=>{ if(!problem())setName(()=>""); });
  }

  return <div class={css.screen}>
    <Show when={can("view")} fallback={<p class={css.empty}>이 기기에는 Git 화면을 볼 권한이 없어요.</p>}>
      <div class={css.settings}>
        <label>작업 폴더 <span class={css.track}>{props.workspace ? "· " + props.workspace + (props.folder ? "" : " (폴더 없음, 마지막 저장소)") : ""}</span></label>
        <div class={css.row}>
          <span class={css.path} data-tip={overview()?.root ?? ""}>{overview()?.root ?? "아직 고르지 않았어요"}</span>
          <Show when={can("manage")}><button disabled={busy()} onClick={()=>void pick()}>폴더 선택</button></Show>
          <button disabled={busy() || !overview()} onClick={()=>void refresh()}>새로 고침</button>
        </div>
        <Show when={overview()}>
          <label>작업 브랜치</label>
          <div class={css.row}>
            <strong>{overview()?.head.branch ?? "브랜치 없음 (detached " + (overview()?.head.oid?.slice(0,7) ?? "") + ")"}</strong>
            <Show when={overview()?.head.upstream}>
              <span class={css.track}>{overview()?.head.upstream} 기준 ↑{overview()?.head.ahead ?? 0} ↓{overview()?.head.behind ?? 0}</span>
            </Show>
            <Dropdown disabled={!can("manage")} aria-label="전환할 브랜치" value={target()} onChange={e=>setTarget(()=>e.currentTarget.value)}>
              <option value="">다른 브랜치…</option>
              <For each={locals().filter(b=>!b.current)}>{b=><option value={b.name}>{b.name}</option>}</For>
            </Dropdown>
            <button disabled={!can("manage") || busy() || !target()} onClick={switchTo}>전환</button>
          </div>
          <label>새 브랜치</label>
          <div class={css.row}>
            <input disabled={!can("manage")} aria-label="새 브랜치 이름" placeholder="이름" value={name()} onInput={e=>setName(()=>e.currentTarget.value)}
              onKeyDown={e=>{ if(e.key==="Enter")create(); }}/>
            <Dropdown disabled={!can("manage")} aria-label="시작점" value={start()} onChange={e=>setStart(()=>e.currentTarget.value)}>
              <option value="">현재 위치에서</option>
              <For each={[...locals(),...remotes()]}>{b=><option value={b.name}>{b.name}</option>}</For>
            </Dropdown>
            <button disabled={!can("manage") || busy() || !name().trim()} onClick={create}>만들고 전환</button>
          </div>
          <label>기준</label>
          <div class={css.row}>
            <Dropdown disabled={!can("manage")} aria-label="기준 브랜치" value={overview()?.base_chosen ? overview()?.base ?? "" : ""} onChange={e=>chooseBase(e.currentTarget.value)}>
              <option value="">{overview()?.head.upstream ? "자동 (upstream " + overview()?.head.upstream + ")" : "없음"}</option>
              <For each={[...locals(),...remotes()].filter(b=>!b.current)}>{b=><option value={b.name}>{b.name}</option>}</For>
            </Dropdown>
            <span class={css.track}>이 브랜치에 없는 커밋이 위로 쌓여요</span>
          </div>
        </Show>
      </div>
      <Show when={problem()}>
        <div class={css.notice} role="alert">
          <span class={css.problem}>{problemText(problem())}</span>
          <button onClick={()=>setProblem(()=>null)}>×</button>
        </div>
      </Show>
      <Show when={overview()} fallback={<p class={css.empty}>폴더 선택을 눌러 Git 저장소(또는 그 안의 폴더)를 고르세요.</p>}>
        {/* Not keyed: a refresh keeps the open floors and files. */}
        {_=><Stack overview={overview() ?? EMPTY} revision={revision()}/>}
      </Show>
    </Show>
  </div>;
}
