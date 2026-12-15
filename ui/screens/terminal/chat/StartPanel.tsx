import FolderOpen from "@lucide/solid/icons/folder-open";
import GitBranch from "@lucide/solid/icons/git-branch";
import Play from "@lucide/solid/icons/play";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { Dropdown } from "../../../shared/components/Dropdown";
import { gitOverview, switchBranch, type GitOverview } from "../../../services/git";
import { can } from "../../../services/host";
import { pickWorkspaceFolder } from "../../../shared/components/FolderPicker";
import { asProblem, problemText } from "../../../shared/gitFormat";
import { STANDALONE, type ChatRole } from "../session/newChat";
import * as css from "./StartPanel.css";

/** What a new session starts with: the worktree's branch, the role and the model. The agent
 * starts empty; the role goes in front of the first message sent to it. */
export function StartPanel(props:{
  folder:string|null; active:boolean; disabled:boolean; ready:boolean;
  roles:ChatRole[]; role:string; pickRole:(key:string)=>void;
  model:string; openModels:()=>void; start:()=>void;
  onRoot:(root:string|null)=>void; onError:(message:string)=>void;
  openProject?:(path:string,name:string)=>void;
}){
  const [overview,setOverview]=createSignal<GitOverview|null>(null);
  const [switching,setSwitching]=createSignal(false);
  const locals=createMemo(()=>overview()?.branches.filter(b=>!b.remote)??[]);
  function show(next:GitOverview|null){
    setOverview(()=>next);
    props.onRoot(next?.root||null);
  }
  // Read again whenever the panel shows: the branch may have moved in the Git screen or the shell.
  createEffect(()=>[props.active,props.folder] as const,([active,folder])=>{
    if(active)void gitOverview(folder).then(show,()=>show(null));
  });
  async function switchTo(branch:string){
    const root=overview()?.root;
    if(!root||!branch||switching())return;
    setSwitching(()=>true);
    try{show(await switchBranch(root,branch))}
    catch(error){props.onError(problemText(asProblem(error)))}
    finally{setSwitching(()=>false)}
  }
  const head=()=>overview()?.head;
  /** The project this terminal works in: its repository's root, else the workspace's folder. */
  const root=()=>overview()?.root||props.folder;
  const rootName=()=>root()?.split(/[\\/]/).filter(Boolean).pop()??"홈 폴더";
  /** Another folder is another project: it opens as a new workspace, this terminal stays. */
  async function changeProject(){
    const picked=await pickWorkspaceFolder().catch(()=>{props.onError("폴더를 고르지 못했습니다.");return null});
    if(!picked)return;
    const [path,name]=picked;
    const same=(a:string|null|undefined)=>!!a&&a.replace(/[\\/]+$/,"").toLowerCase()===path.replace(/[\\/]+$/,"").toLowerCase();
    if(!same(props.folder)&&!same(overview()?.root))props.openProject?.(path,name);
  }
  return <div class={css.panel}>
    <div class={css.row}>
      <Show when={can("manage")&&props.openProject} fallback={
        <span class={css.project} data-tip={root()??undefined}><FolderOpen aria-hidden="true"/>{rootName()}</span>}>
        <button class={css.project} data-tip={(root()??"홈 폴더")+" · 다른 폴더는 새 워크스페이스로 열기"}
          disabled={props.disabled} onClick={()=>void changeProject()}><FolderOpen aria-hidden="true"/>{rootName()}</button>
      </Show>
      <GitBranch aria-hidden="true"/>
      <Show when={overview()} fallback={<span class={css.muted}>Git 저장소 아님</span>}>
        <Dropdown data-dropdown="quiet" aria-label="작업 브랜치" disabled={!can("manage")||props.disabled||switching()}
          onChange={e=>void switchTo(e.currentTarget.value)}>
          <Show when={!head()?.branch}>
            <option value="" selected>detached {head()?.oid?.slice(0,7)??""}</option>
          </Show>
          <For each={locals()} keyed={b=>b.name}>{b=>
            <option value={b().name} selected={b().current}>{b().name}</option>}
          </For>
        </Dropdown>
        <Show when={head()?.upstream}>
          <span class={css.muted}>↑{head()?.ahead??0} ↓{head()?.behind??0}</span>
        </Show>
      </Show>
    </div>
    <div class={css.row}>
      <Dropdown data-dropdown="quiet" aria-label="역할" disabled={props.disabled}
        onChange={e=>props.pickRole(e.currentTarget.value)}>
        <option value={STANDALONE} selected={props.role===STANDALONE}>단독 세션</option>
        <For each={props.roles} keyed={r=>r.key}>{r=>
          <option value={r().key} selected={props.role===r().key}>{r().name}</option>}
        </For>
      </Dropdown>
      <button class={css.model} disabled={props.disabled} aria-haspopup="dialog" onClick={()=>props.openModels()}>
        {props.model||"모델 없음"}
      </button>
      <button class={css.start} disabled={props.disabled||!props.ready} onClick={()=>props.start()}>
        <Play aria-hidden="true"/> 시작
      </button>
    </div>
  </div>;
}
